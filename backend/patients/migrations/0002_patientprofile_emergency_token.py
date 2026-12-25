import uuid

from django.db import migrations, models


def populate_emergency_tokens(apps, schema_editor):
    PatientProfile = apps.get_model('patients', 'PatientProfile')
    for patient in PatientProfile.objects.all():
        patient.emergency_token = uuid.uuid4().hex
        patient.save(update_fields=['emergency_token'])


class Migration(migrations.Migration):

    dependencies = [
        ('patients', '0001_initial'),
    ]

    operations = [
        migrations.AddField(
            model_name='patientprofile',
            name='emergency_token',
            field=models.CharField(max_length=64, null=True),
        ),
        migrations.RunPython(
            populate_emergency_tokens,
            migrations.RunPython.noop,
        ),
        migrations.AlterField(
            model_name='patientprofile',
            name='emergency_token',
            field=models.CharField(
                default=uuid.uuid4,
                max_length=64,
                unique=True,
            ),
        ),
    ]
