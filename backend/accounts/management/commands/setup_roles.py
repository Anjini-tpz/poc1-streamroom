"""Management command to create default role groups and permissions."""

from django.contrib.auth.models import Group, Permission
from django.contrib.contenttypes.models import ContentType
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Create default role groups (admin, participant) with permissions."

    def handle(self, *args, **options):
        # Define custom permissions on a virtual content type
        ct, _ = ContentType.objects.get_or_create(app_label="accounts", model="rolepermission")

        perms_map = {
            "can_stream": "Can publish media streams",
            "can_view_admin": "Can access admin dashboard",
            "can_manage_users": "Can create and manage user accounts",
            "can_view_streams": "Can view live stream list",
        }

        created_perms = {}
        for codename, name in perms_map.items():
            perm, created = Permission.objects.get_or_create(
                codename=codename,
                content_type=ct,
                defaults={"name": name},
            )
            created_perms[codename] = perm
            if created:
                self.stdout.write(f"  Created permission: {codename}")

        # Admin group — all permissions
        admin_group, created = Group.objects.get_or_create(name="admin")
        admin_group.permissions.set(created_perms.values())
        self.stdout.write(
            self.style.SUCCESS(f"{'Created' if created else 'Updated'} group: admin ({admin_group.permissions.count()} perms)")
        )

        # Participant group — stream + view streams
        participant_group, created = Group.objects.get_or_create(name="participant")
        participant_group.permissions.set([
            created_perms["can_stream"],
            created_perms["can_view_streams"],
        ])
        self.stdout.write(
            self.style.SUCCESS(f"{'Created' if created else 'Updated'} group: participant ({participant_group.permissions.count()} perms)")
        )
