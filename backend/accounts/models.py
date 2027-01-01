"""Platform user model for production authentication."""

from __future__ import annotations

import uuid

from django.contrib.auth.hashers import check_password, make_password
from django.db import models


class PlatformUser(models.Model):
    class Role(models.TextChoices):
        PATIENT = 'PATIENT', 'Patient'
        DOCTOR = 'DOCTOR', 'Doctor'
        RECEPTIONIST = 'RECEPTIONIST', 'Receptionist'
        SUPER_ADMIN = 'SUPER_ADMIN', 'Super Admin'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    email = models.EmailField(unique=True, db_index=True)
    phone_number = models.CharField(
        max_length=15,
        unique=True,
        null=True,
        blank=True,
        help_text='Bare 10-digit Indian mobile number used for patient OTP login.',
    )
    password_hash = models.CharField(max_length=255)
    role = models.CharField(max_length=20, choices=Role.choices, db_index=True)
    linked_patient = models.ForeignKey(
        'patients.PatientProfile',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='platform_users',
    )
    linked_doctor = models.ForeignKey(
        'doctors.DoctorProfile',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='platform_users',
    )
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'accounts_platform_user'
        ordering = ['-created_at']

    def set_password(self, raw_password: str):
        self.password_hash = make_password(raw_password)

    def check_password(self, raw_password: str) -> bool:
        return check_password(raw_password, self.password_hash)

    def __str__(self):
        return f"{self.email} ({self.role})"


class Notification(models.Model):
    class Role(models.TextChoices):
        PATIENT = 'PATIENT', 'Patient'
        DOCTOR = 'DOCTOR', 'Doctor'
        RECEPTIONIST = 'RECEPTIONIST', 'Receptionist'
        SUPER_ADMIN = 'SUPER_ADMIN', 'Super Admin'

    class EventType(models.TextChoices):
        APPOINTMENT_BOOKED = 'APPOINTMENT_BOOKED', 'Appointment Booked'
        TOKEN_ISSUED = 'TOKEN_ISSUED', 'Token Issued'
        RX_ISSUED = 'RX_ISSUED', 'Smart Rx Issued'
        CONSULTATION_COMPLETED = 'CONSULTATION_COMPLETED', 'Consultation Completed'
        REFUND_UPDATED = 'REFUND_UPDATED', 'Refund Updated'
        EMERGENCY_QR_ACCESSED = 'EMERGENCY_QR_ACCESSED', 'Emergency QR Accessed'
        REPORT_UPLOADED = 'REPORT_UPLOADED', 'Report Uploaded'
        DOCTOR_VERIFIED = 'DOCTOR_VERIFIED', 'Doctor Verified'
        TRIAL_REMINDER = 'TRIAL_REMINDER', 'Trial Reminder'
        UPI_PAYMENT_RECEIVED = 'UPI_PAYMENT_RECEIVED', 'UPI Payment Received'
        CERT_PENDING_REVIEW = 'CERT_PENDING_REVIEW', 'Certificate Pending Review'
        GRIEVANCE_UPDATED = 'GRIEVANCE_UPDATED', 'Grievance Updated'
        DAILY_CLOSING_SUMMARY = 'DAILY_CLOSING_SUMMARY', 'Daily Closing Summary'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    role = models.CharField(max_length=20, choices=Role.choices, db_index=True)
    event_type = models.CharField(max_length=40, choices=EventType.choices, db_index=True)
    recipient_email = models.CharField(max_length=254, blank=True, db_index=True)
    recipient_profile_id = models.UUIDField(null=True, blank=True, db_index=True)
    clinic_slug = models.CharField(max_length=160, blank=True, db_index=True)
    params = models.JSONField(default=dict, blank=True)
    target_tab = models.CharField(max_length=40, blank=True)
    is_read = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'accounts_notification'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.role} / {self.event_type} / {self.id}"
