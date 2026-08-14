# pyrefly: ignore [missing-import]
from rest_framework import serializers

from .models import Session, Stream


class SessionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Session
        fields = ("id", "user_id", "identity", "display_name", "role", "created_at")
        read_only_fields = fields


class StreamSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(source="session.display_name", read_only=True)
    identity = serializers.CharField(source="session.identity", read_only=True)
    role = serializers.CharField(source="session.role", read_only=True)

    class Meta:
        model = Stream
        fields = (
            "id",
            "status",
            "started_at",
            "ended_at",
            "last_seq",
            "metrics",
            "display_name",
            "identity",
            "role",
        )
        read_only_fields = fields
