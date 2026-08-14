"""Authentication views: login, logout, refresh, me, register, user management."""

from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.models import Group
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .permissions import IsAdmin
from .tokens import (
    create_access_token,
    create_refresh_token,
    decode_refresh_token,
)

User = get_user_model()


def _user_to_dict(user) -> dict:
    """Serialize a User instance to a safe dict including Employee ID."""
    groups = list(user.groups.values_list("name", flat=True))
    emp_id = ""
    if hasattr(user, "profile") and user.profile:
        emp_id = user.profile.emp_id
    else:
        emp_id = f"EMP-{user.username.upper()}"

    return {
        "id": user.pk,
        "username": user.username,
        "emp_id": emp_id,
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "display_name": user.get_full_name() or user.username,
        "is_staff": user.is_staff,
        "is_superuser": user.is_superuser,
        "is_active": user.is_active,
        "groups": groups,
        "role": groups[0] if groups else ("admin" if user.is_superuser else "participant"),
        "date_joined": user.date_joined.isoformat(),
    }


def _set_auth_cookies(response: Response, user) -> Response:
    """Set HttpOnly access + refresh token cookies on the response."""
    from django.conf import settings

    access = create_access_token(user)
    refresh = create_refresh_token(user)

    access_max_age = getattr(settings, "ACCESS_TOKEN_LIFETIME_SECONDS", 900)
    refresh_max_age = getattr(settings, "REFRESH_TOKEN_LIFETIME_SECONDS", 86400)
    secure = getattr(settings, "SESSION_COOKIE_SECURE", True)

    response.set_cookie(
        key="access_token",
        value=access,
        max_age=access_max_age,
        httponly=True,
        secure=secure,
        samesite="Lax",
        path="/",
    )
    response.set_cookie(
        key="refresh_token",
        value=refresh,
        max_age=refresh_max_age,
        httponly=True,
        secure=secure,
        samesite="Lax",
        path="/api/auth/refresh/",
    )
    return response


def _clear_auth_cookies(response: Response) -> Response:
    """Clear auth cookies."""
    response.delete_cookie("access_token", path="/")
    response.delete_cookie("refresh_token", path="/api/auth/refresh/")
    return response


@api_view(["POST"])
@permission_classes([AllowAny])
def login_view(request):
    """Authenticate with username or emp_id + password. Sets HttpOnly auth cookies."""
    username_or_emp = (request.data.get("username") or "").strip()
    password = request.data.get("password") or ""

    if not username_or_emp or not password:
        return Response(
            {"detail": "Username/Employee ID and password are required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Check if input matches an emp_id
    from .models import UserProfile
    profile = UserProfile.objects.filter(emp_id__iexact=username_or_emp).first()
    target_username = profile.user.username if profile else username_or_emp

    user = authenticate(request, username=target_username, password=password)
    if user is None:
        return Response(
            {"detail": "Invalid credentials."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    if not user.is_active:
        return Response(
            {"detail": "Account is deactivated."},
            status=status.HTTP_403_FORBIDDEN,
        )

    response = Response({"user": _user_to_dict(user)})
    return _set_auth_cookies(response, user)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout_view(request):
    """Clear auth cookies (logout)."""
    response = Response({"detail": "Logged out."})
    return _clear_auth_cookies(response)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def change_password_view(request):
    """Allow any authenticated user to change their own password."""
    old_password = request.data.get("old_password") or ""
    new_password = request.data.get("new_password") or ""

    if not old_password or not new_password:
        return Response({"detail": "Old password and new password are required."}, status=400)

    if not request.user.check_password(old_password):
        return Response({"detail": "Incorrect current password."}, status=400)

    if len(new_password) < 8:
        return Response({"detail": "New password must be at least 8 characters long."}, status=400)

    request.user.set_password(new_password)
    request.user.save(update_fields=["password"])

    response = Response({"detail": "Password changed successfully."})
    return _set_auth_cookies(response, request.user)


@api_view(["POST"])
@permission_classes([AllowAny])
def refresh_view(request):
    """Refresh the access token using the refresh_token cookie."""
    import jwt as pyjwt

    refresh_token = request.COOKIES.get("refresh_token")
    if not refresh_token:
        return Response(
            {"detail": "No refresh token cookie."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    try:
        payload = decode_refresh_token(refresh_token)
    except pyjwt.ExpiredSignatureError:
        response = Response(
            {"detail": "Refresh token expired. Please log in again."},
            status=status.HTTP_401_UNAUTHORIZED,
        )
        return _clear_auth_cookies(response)
    except pyjwt.InvalidTokenError as exc:
        return Response(
            {"detail": f"Invalid refresh token: {exc}"},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    user_id = payload.get("sub")
    try:
        user = User.objects.get(pk=user_id, is_active=True)
    except User.DoesNotExist:
        return Response(
            {"detail": "User not found or inactive."},
            status=status.HTTP_401_UNAUTHORIZED,
        )

    # Issue new access token only (refresh token stays valid)
    from django.conf import settings as django_settings

    access = create_access_token(user)
    access_max_age = getattr(django_settings, "ACCESS_TOKEN_LIFETIME_SECONDS", 900)
    secure = getattr(django_settings, "SESSION_COOKIE_SECURE", True)

    response = Response({"user": _user_to_dict(user)})
    response.set_cookie(
        key="access_token",
        value=access,
        max_age=access_max_age,
        httponly=True,
        secure=secure,
        samesite="Lax",
        path="/",
    )
    return response


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def me_view(request):
    """Return the currently authenticated user's profile."""
    return Response({"user": _user_to_dict(request.user)})


@api_view(["POST"])
@permission_classes([IsAdmin])
def register_view(request):
    """Admin-only: create a new user and assign a role group & Employee ID."""
    from .models import UserProfile

    username = (request.data.get("username") or "").strip()
    emp_id = (request.data.get("emp_id") or "").strip().upper()
    password = request.data.get("password") or ""
    email = (request.data.get("email") or "").strip()
    first_name = (request.data.get("first_name") or "").strip()
    last_name = (request.data.get("last_name") or "").strip()
    role = (request.data.get("role") or "participant").strip().lower()

    if not username:
        return Response({"detail": "username is required."}, status=400)
    if not password:
        return Response({"detail": "password is required."}, status=400)
    if len(password) < 8:
        return Response({"detail": "Password must be at least 8 characters."}, status=400)

    if User.objects.filter(username=username).exists():
        return Response({"detail": "Username already exists."}, status=409)

    if emp_id and UserProfile.objects.filter(emp_id=emp_id).exists():
        return Response({"detail": f"Employee ID '{emp_id}' already exists."}, status=409)

    user = User.objects.create_user(
        username=username,
        password=password,
        email=email,
        first_name=first_name,
        last_name=last_name,
    )

    if emp_id:
        profile, _ = UserProfile.objects.get_or_create(user=user)
        profile.emp_id = emp_id
        profile.save()

    # Assign role group
    try:
        group = Group.objects.get(name=role)
        user.groups.add(group)
    except Group.DoesNotExist:
        pass  # Role group doesn't exist yet; user has no group

    if role == "admin":
        user.is_staff = True
        user.save(update_fields=["is_staff"])

    return Response({"user": _user_to_dict(user)}, status=status.HTTP_201_CREATED)


@api_view(["GET"])
@permission_classes([IsAdmin])
def list_users_view(request):
    """Admin-only: list all users."""
    users = User.objects.all().order_by("-date_joined")
    return Response({"users": [_user_to_dict(u) for u in users]})


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAdmin])
def manage_user_view(request, user_id):
    """Admin-only: update or deactivate a user."""
    from .models import UserProfile

    try:
        user = User.objects.get(pk=user_id)
    except User.DoesNotExist:
        return Response({"detail": "User not found."}, status=404)

    if request.method == "DELETE":
        user.is_active = False
        user.save(update_fields=["is_active"])
        return Response({"detail": "User deactivated.", "user": _user_to_dict(user)})

    # PATCH
    fields_to_update = []
    if "first_name" in request.data:
        user.first_name = request.data["first_name"]
        fields_to_update.append("first_name")
    if "last_name" in request.data:
        user.last_name = request.data["last_name"]
        fields_to_update.append("last_name")
    if "email" in request.data:
        user.email = request.data["email"]
        fields_to_update.append("email")
    if "is_active" in request.data:
        user.is_active = bool(request.data["is_active"])
        fields_to_update.append("is_active")
    if "password" in request.data:
        pwd = request.data["password"]
        if len(pwd) < 8:
            return Response({"detail": "Password must be at least 8 characters."}, status=400)
        user.set_password(pwd)
        fields_to_update.append("password")

    if fields_to_update:
        user.save(update_fields=fields_to_update)

    if "emp_id" in request.data:
        new_emp_id = (request.data.get("emp_id") or "").strip().upper()
        if new_emp_id and UserProfile.objects.filter(emp_id=new_emp_id).exclude(user=user).exists():
            return Response({"detail": f"Employee ID '{new_emp_id}' is already assigned to another user."}, status=409)
        if new_emp_id:
            profile, _ = UserProfile.objects.get_or_create(user=user)
            profile.emp_id = new_emp_id
            profile.save()

    # Update role group if provided
    role = (request.data.get("role") or "").strip().lower()
    if role:
        user.groups.clear()
        try:
            group = Group.objects.get(name=role)
            user.groups.add(group)
        except Group.DoesNotExist:
            pass
        user.is_staff = role == "admin"
        user.save(update_fields=["is_staff"])

    return Response({"user": _user_to_dict(user)})
