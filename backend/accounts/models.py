import hashlib
import secrets
import uuid

from django.conf import settings
from django.db import models
from django.db.models.signals import post_save
from django.dispatch import receiver


class ServiceAPIKey(models.Model):
    """API key for service-to-service authentication (gateway, ai-worker)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=100, unique=True, help_text="Service name, e.g. 'ai-worker'")
    prefix = models.CharField(max_length=8, db_index=True, help_text="First 8 chars of key for identification")
    key_hash = models.CharField(max_length=64, help_text="SHA-256 hex digest of the full key")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Service API Key"
        verbose_name_plural = "Service API Keys"

    def __str__(self) -> str:
        return f"{self.name} ({self.prefix}...)"

    @classmethod
    def generate(cls, name: str) -> tuple["ServiceAPIKey", str]:
        """Create a new API key. Returns (instance, raw_key). Raw key is shown once."""
        raw_key = secrets.token_urlsafe(48)
        prefix = raw_key[:8]
        key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
        instance = cls.objects.create(name=name, prefix=prefix, key_hash=key_hash)
        return instance, raw_key

    @classmethod
    def verify(cls, raw_key: str) -> "ServiceAPIKey | None":
        """Verify a raw API key. Returns the key instance if valid, else None."""
        if not raw_key or len(raw_key) < 8:
            return None
        key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
        try:
            return cls.objects.get(key_hash=key_hash, is_active=True)
        except cls.DoesNotExist:
            return None


class UserProfile(models.Model):
    """Stores extended user details including Employee ID."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile"
    )
    emp_id = models.CharField(
        max_length=50, unique=True, db_index=True, help_text="Employee ID (e.g. EMP001)"
    )

    def __str__(self) -> str:
        return f"{self.user.username} ({self.emp_id})"


@receiver(post_save, sender=settings.AUTH_USER_MODEL)
def ensure_user_profile(sender, instance, created, **kwargs):
    """Ensure every User has a linked UserProfile with a unique emp_id."""
    try:
        from django.db import connection
        if "accounts_userprofile" not in connection.introspection.table_names():
            return
    except Exception:
        return

    try:
        if hasattr(instance, "profile") and instance.profile is not None:
            return
    except Exception:
        pass

    try:
        base_emp = f"EMP-{instance.username.upper()}"
        emp_id = base_emp
        counter = 1
        while UserProfile.objects.filter(emp_id=emp_id).exclude(user=instance).exists():
            emp_id = f"{base_emp}-{counter}"
            counter += 1

        UserProfile.objects.get_or_create(user=instance, defaults={"emp_id": emp_id})
    except Exception:
        pass
