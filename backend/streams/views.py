from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from accounts.permissions import IsAdmin, IsAdminOrServiceKey, IsAuthenticatedOrServiceKey

from .models import Session, Stream
from .serializers import SessionSerializer, StreamSerializer
from .tokens import issue_gateway_token, new_identity


@api_view(["GET"])
@permission_classes([AllowAny])
def health(_request):
    return Response({"ok": True, "service": "poc1-backend"})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def create_session(request):
    user = request.user
    role = (request.data.get("role") or Session.ROLE_PARTICIPANT).strip().lower()
    if role not in (Session.ROLE_PARTICIPANT, Session.ROLE_ADMIN):
        return Response({"detail": "role must be participant or admin"}, status=400)

    # Derive role from user's groups if not explicitly provided
    if user.is_superuser or user.groups.filter(name="admin").exists():
        allowed_roles = [Session.ROLE_PARTICIPANT, Session.ROLE_ADMIN]
    else:
        allowed_roles = [Session.ROLE_PARTICIPANT]

    if role not in allowed_roles:
        return Response({"detail": "You do not have permission for this role."}, status=403)

    identity = (request.data.get("identity") or "").strip() or new_identity(
        "admin" if role == Session.ROLE_ADMIN else "user"
    )
    display_name = (
        (request.data.get("display_name") or "").strip()
        or user.get_full_name()
        or user.username
    )

    session, _created = Session.objects.update_or_create(
        identity=identity,
        defaults={
            "display_name": display_name,
            "role": role,
            "user": user,
        },
    )
    return Response(SessionSerializer(session).data, status=status.HTTP_201_CREATED)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@transaction.atomic
def create_stream(request):
    identity = (request.data.get("identity") or "").strip()
    if not identity:
        return Response({"detail": "identity required"}, status=400)

    session = get_object_or_404(Session, identity=identity)

    # Verify ownership: user must own this session (or be admin/superuser)
    if session.user_id and session.user_id != request.user.pk:
        if not (request.user.is_superuser or request.user.groups.filter(name="admin").exists()):
            return Response({"detail": "You do not own this session."}, status=403)

    stream = Stream.objects.create(session=session, status=Stream.STATUS_LIVE)
    token = issue_gateway_token(
        identity=session.identity,
        role=session.role,
        stream_id=str(stream.id),
    )
    return Response(
        {
            "stream": StreamSerializer(stream).data,
            "gateway_token": token,
            "media_path": "/media",
        },
        status=status.HTTP_201_CREATED,
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def stop_stream(request, stream_id):
    stream = get_object_or_404(Stream, id=stream_id)

    # Verify ownership
    if stream.session.user_id and stream.session.user_id != request.user.pk:
        if not (request.user.is_superuser or request.user.groups.filter(name="admin").exists()):
            return Response({"detail": "You do not own this stream."}, status=403)

    if stream.status != Stream.STATUS_STOPPED:
        stream.status = Stream.STATUS_STOPPED
        stream.ended_at = timezone.now()
        stream.save(update_fields=["status", "ended_at"])
    return Response(StreamSerializer(stream).data)


@api_view(["GET"])
@permission_classes([IsAuthenticatedOrServiceKey])
def list_streams(request):
    qs = Stream.objects.select_related("session").all()
    status_filter = (request.query_params.get("status") or "").strip()
    if status_filter:
        qs = qs.filter(status=status_filter)
    return Response(StreamSerializer(qs, many=True).data)


@api_view(["POST"])
@permission_classes([IsAdmin])
def admin_subscribe_token(request):
    """Issue a gateway token for admin subscribe_all (no stream publish required)."""
    identity = (request.data.get("identity") or "").strip()
    if not identity:
        return Response({"detail": "identity required"}, status=400)
    session = get_object_or_404(Session, identity=identity)
    if session.role != Session.ROLE_ADMIN:
        return Response({"detail": "admin role required"}, status=403)
    token = issue_gateway_token(identity=session.identity, role=session.role, stream_id=None)
    return Response({"gateway_token": token, "media_path": "/media"})


@api_view(["POST"])
@permission_classes([IsAdminOrServiceKey])
def gateway_report(request):
    """Gateway pushes lightweight stream metrics/state (no media)."""
    stream_id = request.data.get("stream_id")
    if not stream_id:
        return Response({"detail": "stream_id required"}, status=400)
    stream = get_object_or_404(Stream, id=stream_id)
    last_seq = request.data.get("last_seq")
    metrics = request.data.get("metrics") or {}
    fields = []
    if last_seq is not None:
        stream.last_seq = int(last_seq)
        fields.append("last_seq")
    if isinstance(metrics, dict):
        stream.metrics = {**(stream.metrics or {}), **metrics}
        fields.append("metrics")
    if fields:
        stream.save(update_fields=fields)
    return Response({"ok": True})
