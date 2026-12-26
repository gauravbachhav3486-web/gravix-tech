"""Serializers for structured portal notifications."""

from __future__ import annotations

from rest_framework import serializers

from accounts.models import Notification
from accounts.notifications import sanitize_notification_params


class NotificationSerializer(serializers.ModelSerializer):
    timestamp = serializers.DateTimeField(source='created_at', read_only=True)
    params = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = (
            'id',
            'role',
            'event_type',
            'params',
            'target_tab',
            'is_read',
            'created_at',
            'timestamp',
        )

    def get_params(self, obj: Notification) -> dict[str, str]:
        return sanitize_notification_params(obj.params)
