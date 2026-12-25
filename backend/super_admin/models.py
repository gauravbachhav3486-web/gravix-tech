import uuid

from django.core.exceptions import PermissionDenied
from django.db import models
from django.utils import timezone

from GravixHealth.security import sanitize_text


class AuditLogQuerySet(models.QuerySet):
    def delete(self):
        raise PermissionDenied("Audit logs are immutable")


class AuditLogManager(models.Manager.from_queryset(AuditLogQuerySet)):
    pass


class AuditLog(models.Model):
    """Append-only, metadata-only security audit event."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    timestamp = models.DateTimeField(auto_now_add=True, db_index=True)
    actor_hashed_id = models.CharField(max_length=64, db_index=True)
    actor_role = models.CharField(max_length=20)
    action_type = models.CharField(max_length=100)
    target_resource_type = models.CharField(max_length=100)
    metadata_json = models.JSONField(default=dict, blank=True)

    objects = AuditLogManager()

    class Meta:
        db_table = 'super_admin_audit_log'
        ordering = ['-timestamp']

    def delete(self, *args, **kwargs):
        raise PermissionDenied("Audit logs are immutable")

    def __str__(self):
        return f"{self.action_type} by {self.actor_role}"


class GrievanceTicket(models.Model):
    """Two-way patient <-> doctor grievance with Super Admin resolution."""

    class Direction(models.TextChoices):
        PATIENT_TO_DOCTOR = 'PATIENT_TO_DOCTOR', 'Patient to Doctor'
        DOCTOR_TO_PATIENT = 'DOCTOR_TO_PATIENT', 'Doctor to Patient'

    class Status(models.TextChoices):
        OPEN = 'OPEN', 'Open'
        WARNING_ISSUED = 'WARNING_ISSUED', 'Warning Issued'
        ACCOUNT_RESTRICTED = 'ACCOUNT_RESTRICTED', 'Account Restricted'
        RESOLVED = 'RESOLVED', 'Resolved'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    ticket_code = models.CharField(max_length=30, unique=True, blank=True)
    direction = models.CharField(max_length=30, choices=Direction.choices)
    patient = models.ForeignKey(
        'patients.PatientProfile',
        on_delete=models.PROTECT,
        related_name='grievance_tickets',
    )
    doctor = models.ForeignKey(
        'doctors.DoctorProfile',
        on_delete=models.PROTECT,
        related_name='grievance_tickets',
    )
    category = models.CharField(max_length=100)
    description = models.TextField()
    status = models.CharField(
        max_length=30,
        choices=Status.choices,
        default=Status.OPEN,
        db_index=True,
    )
    admin_note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'super_admin_grievance_ticket'
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        self.category = sanitize_text(self.category)
        self.description = sanitize_text(self.description)
        if self.admin_note:
            self.admin_note = sanitize_text(self.admin_note)
        if not self.ticket_code:
            year = timezone.now().year
            prefix = f'GRX-CMP-{year}-'
            last_ticket = (
                GrievanceTicket.objects.filter(ticket_code__startswith=prefix)
                .order_by('-ticket_code')
                .values_list('ticket_code', flat=True)
                .first()
            )
            sequence = 1
            if last_ticket:
                sequence = int(last_ticket.rsplit('-', 1)[1]) + 1
            self.ticket_code = f'{prefix}{sequence:02d}'
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.ticket_code} — {self.get_direction_display()} — {self.status}"
