from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('streams', '0001_initial'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name='session',
            name='user',
            field=models.ForeignKey(
                blank=True,
                help_text='Linked Django user (optional for backward compat)',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='sessions',
                to=settings.AUTH_USER_MODEL,
            ),
        ),
    ]
