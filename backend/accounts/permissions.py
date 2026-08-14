"""Custom DRF permission classes for role-based access control."""

from rest_framework.permissions import BasePermission


class IsAdmin(BasePermission):
    """Allow access only to authenticated users in the 'admin' group (or superusers)."""

    def has_permission(self, request, view):
        user = request.user
        if not user or not getattr(user, "is_authenticated", False):
            return False
        if getattr(user, "is_superuser", False):
            return True
        return user.groups.filter(name="admin").exists()


class IsParticipant(BasePermission):
    """Allow access to authenticated users in the 'participant' group (or admin/superuser)."""

    def has_permission(self, request, view):
        user = request.user
        if not user or not getattr(user, "is_authenticated", False):
            return False
        if getattr(user, "is_superuser", False):
            return True
        return user.groups.filter(name__in=["participant", "admin"]).exists()


class IsServiceKey(BasePermission):
    """Allow access only to requests authenticated via ServiceAPIKey."""

    def has_permission(self, request, view):
        user = request.user
        if not user:
            return False
        return getattr(user, "is_service", False)


class IsAdminOrServiceKey(BasePermission):
    """Allow access to admin users OR service API key authenticated requests."""

    def has_permission(self, request, view):
        user = request.user
        if not user or not getattr(user, "is_authenticated", False):
            return False
        if getattr(user, "is_service", False):
            return True
        if getattr(user, "is_superuser", False):
            return True
        return user.groups.filter(name="admin").exists()


class IsAuthenticatedOrServiceKey(BasePermission):
    """Allow access to any authenticated user OR service API key."""

    def has_permission(self, request, view):
        user = request.user
        if not user:
            return False
        if getattr(user, "is_service", False):
            return True
        return getattr(user, "is_authenticated", False)
