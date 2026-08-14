import uuid

from django.conf import settings
from django.db import models


class Session(models.Model):
    ROLE_PARTICIPANT = "participant"
    ROLE_ADMIN = "admin"
    ROLE_CHOICES = [
        (ROLE_PARTICIPANT, "Participant"),
        (ROLE_ADMIN, "Admin"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="sessions",
        help_text="Linked Django user (optional for backward compat)",
    )
    identity = models.CharField(max_length=64, unique=True, db_index=True)
    display_name = models.CharField(max_length=120)
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default=ROLE_PARTICIPANT)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return f"{self.display_name} ({self.role})"


class Stream(models.Model):
    STATUS_LIVE = "live"
    STATUS_STOPPED = "stopped"
    STATUS_CHOICES = [
        (STATUS_LIVE, "Live"),
        (STATUS_STOPPED, "Stopped"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    session = models.ForeignKey(Session, on_delete=models.CASCADE, related_name="streams")
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_LIVE)
    started_at = models.DateTimeField(auto_now_add=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    last_seq = models.BigIntegerField(default=0)
    metrics = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-started_at"]

    def __str__(self) -> str:
        return f"{self.session.display_name} [{self.status}]"
