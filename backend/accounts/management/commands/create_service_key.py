"""Management command to create a service API key."""

from django.core.management.base import BaseCommand

from accounts.models import ServiceAPIKey


class Command(BaseCommand):
    help = "Generate a new service API key for internal service-to-service auth."

    def add_arguments(self, parser):
        parser.add_argument("--name", required=True, help="Service name (e.g. ai-worker, gateway)")

    def handle(self, *args, **options):
        name = options["name"]

        if ServiceAPIKey.objects.filter(name=name).exists():
            self.stderr.write(self.style.WARNING(f"Service key '{name}' already exists. Delete it first to regenerate."))
            return

        key_obj, raw_key = ServiceAPIKey.generate(name)
        self.stdout.write(self.style.SUCCESS(f"Created service API key for '{name}':"))
        self.stdout.write(f"  Key: {raw_key}")
        self.stdout.write(f"  Prefix: {key_obj.prefix}")
        self.stdout.write("")
        self.stdout.write(self.style.WARNING("Store this key securely — it will NOT be shown again."))
