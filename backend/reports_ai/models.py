import uuid
import os
from pathlib import Path

from django.db import models
from GravixHealth.security import sanitize_text


def report_upload_path(instance, filename):
    suffix = Path(filename).suffix.lower()
    if suffix not in {'.pdf', '.jpg', '.jpeg', '.png'}:
        suffix = '.bin'
    safe_base = os.path.basename(filename)
    return f"vault/{uuid.uuid4().hex}{suffix}"


class MedicalReport(models.Model):
    class ReportType(models.TextChoices):
        LAB_REPORT = 'LAB_REPORT', 'Lab Report'
        XRAY_IMAGE = 'XRAY_IMAGE', 'X-Ray Image'
        MRI_SCAN = 'MRI_SCAN', 'MRI Scan'
        OTHER = 'OTHER', 'Other'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    patient = models.ForeignKey(
        'patients.PatientProfile',
        on_delete=models.CASCADE,
        related_name='medical_reports',
    )
    title = models.CharField(max_length=200)
    report_type = models.CharField(max_length=20, choices=ReportType.choices)
    file = models.FileField(upload_to=report_upload_path)
    mime_type = models.CharField(max_length=100)
    file_size_bytes = models.PositiveBigIntegerField(default=0)
    external_lab_link = models.URLField(blank=True)
    extracted_text = models.TextField(blank=True)
    ai_summary = models.TextField(blank=True)
    ai_flags = models.JSONField(default=list, blank=True)
    ai_summary_translations = models.JSONField(default=dict, blank=True)
    regeneration_count = models.PositiveSmallIntegerField(default=0)
    is_doctor_reviewed = models.BooleanField(default=False)
    reviewed_by = models.ForeignKey(
        'doctors.DoctorProfile',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='reviewed_reports',
    )
    doctor_clinical_note = models.TextField(blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    verified_by_doctor = models.ForeignKey(
        'doctors.DoctorProfile',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='verified_reports',
    )
    verified_at = models.DateTimeField(null=True, blank=True)
    doctor_verification_note = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'reports_ai_medical_report'
        ordering = ['-created_at']

    def save(self, *args, **kwargs):
        self.title = sanitize_text(self.title)
        if self.doctor_clinical_note:
            self.doctor_clinical_note = sanitize_text(self.doctor_clinical_note)
        if self.doctor_verification_note:
            self.doctor_verification_note = sanitize_text(
                self.doctor_verification_note
            )
        if self.ai_summary:
            self.ai_summary = sanitize_text(self.ai_summary)
        if self.ai_summary_translations:
            self.ai_summary_translations = {
                str(language): sanitize_text(str(body))
                for language, body in self.ai_summary_translations.items()
                if str(body).strip()
            }
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.title} — {self.patient_id}"


class AdvisedLabTest(models.Model):
    class Status(models.TextChoices):
        PENDING = 'PENDING', 'Pending'
        COMPLETED = 'COMPLETED', 'Completed'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    patient = models.ForeignKey(
        'patients.PatientProfile',
        on_delete=models.CASCADE,
        related_name='advised_lab_tests',
    )
    doctor = models.ForeignKey(
        'doctors.DoctorProfile',
        on_delete=models.CASCADE,
        related_name='advised_lab_tests',
    )
    test_name = models.CharField(max_length=200)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
    )
    linked_report = models.ForeignKey(
        MedicalReport,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='advised_tests',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'reports_ai_advised_lab_test'
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.test_name} — {self.status}"
