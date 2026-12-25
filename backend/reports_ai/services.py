"""Secure report ingestion and local educational AI orchestration."""

from __future__ import annotations

import io
import os
import uuid
import warnings
import zlib
from dataclasses import dataclass
from pathlib import Path

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone

from doctors.services import REQUIRED_VERIFICATION_STATUS
from patients.services import check_doctor_consent
from super_admin.services import record_audit_log

from .ai_engine import (
    DISCLAIMER,
    MAX_TEXT_CHARS,
    apply_clinical_safety_filter,
    build_educational_summary,
    build_educational_translations,
    extract_report_text,
)
from .models import AdvisedLabTest, MedicalReport


MAX_REGENERATIONS = 2
MAX_IMAGE_PIXELS = 25_000_000
PDF_MIME = 'application/pdf'
JPEG_MIME = 'image/jpeg'
PNG_MIME = 'image/png'
ALLOWED_MIME_TYPES = {PDF_MIME, JPEG_MIME, PNG_MIME}
MIME_EXTENSIONS = {PDF_MIME: '.pdf', JPEG_MIME: '.jpg', PNG_MIME: '.png'}
SIGNATURES = (
    (b'%PDF-', PDF_MIME),
    (b'\xff\xd8\xff', JPEG_MIME),
    (b'\x89PNG\r\n\x1a\n', PNG_MIME),
)


class UploadValidationError(ValueError):
    """Raised when an upload fails a server-side security check."""


class RegenerationLimitExceeded(Exception):
    """Raised when a report has exhausted its two AI regenerations."""


@dataclass(frozen=True)
class SanitizedUpload:
    content: bytes
    mime_type: str
    extension: str
    stored_name: str
    original_name: str

    @property
    def size(self) -> int:
        return len(self.content)


def _detect_mime(data: bytes) -> str | None:
    for signature, mime_type in SIGNATURES:
        if data.startswith(signature):
            return mime_type
    return None


def _sanitize_jpeg_fallback(data: bytes) -> bytes:
    if not data.startswith(b'\xff\xd8'):
        raise UploadValidationError('Invalid JPEG header')
    output = bytearray(b'\xff\xd8')
    position = 2
    while position < len(data):
        marker_position = data.find(b'\xff', position)
        if marker_position < 0:
            break
        if marker_position + 1 >= len(data):
            break
        marker = data[marker_position + 1]
        if marker == 0xff:
            position = marker_position + 1
            continue
        if marker in (0xd8, 0x01) or 0xd0 <= marker <= 0xd7:
            output.extend(data[marker_position:marker_position + 2])
            position = marker_position + 2
            continue
        if marker == 0xd9:
            output.extend(b'\xff\xd9')
            return bytes(output)
        if marker_position + 4 > len(data):
            break
        length = int.from_bytes(data[marker_position + 2:marker_position + 4], 'big')
        segment_end = marker_position + 2 + length
        if length < 2 or segment_end > len(data):
            break
        segment = data[marker_position:segment_end]
        position = segment_end
        if 0xe0 <= marker <= 0xef or marker == 0xfe:
            continue
        output.extend(segment)
        if marker == 0xda:
            output.extend(data[position:])
            return bytes(output)
    raise UploadValidationError('JPEG could not be safely sanitized')


def _sanitize_png_fallback(data: bytes) -> bytes:
    signature = b'\x89PNG\r\n\x1a\n'
    if not data.startswith(signature):
        raise UploadValidationError('Invalid PNG header')
    allowed = {b'IHDR', b'PLTE', b'IDAT', b'IEND', b'tRNS'}
    output = bytearray(signature)
    position = 8
    while position + 12 <= len(data):
        length = int.from_bytes(data[position:position + 4], 'big')
        chunk_type = data[position + 4:position + 8]
        chunk_end = position + 12 + length
        if chunk_end > len(data):
            break
        chunk_data = data[position + 8:position + 8 + length]
        if chunk_type in allowed:
            output.extend(length.to_bytes(4, 'big'))
            output.extend(chunk_type)
            output.extend(chunk_data)
            checksum = zlib.crc32(chunk_type + chunk_data) & 0xffffffff
            output.extend(checksum.to_bytes(4, 'big'))
        position = chunk_end
        if chunk_type == b'IEND':
            return bytes(output)
    raise UploadValidationError('PNG could not be safely sanitized')


def _sanitize_image_with_pillow(data: bytes, mime_type: str) -> bytes:
    try:
        from PIL import Image
    except ImportError:
        if mime_type == JPEG_MIME:
            return _sanitize_jpeg_fallback(data)
        return _sanitize_png_fallback(data)

    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error', Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as image:
                image.load()
                width, height = image.size
                if width <= 0 or height <= 0 or width * height > MAX_IMAGE_PIXELS:
                    raise UploadValidationError('Image dimensions are unsafe')

                output = io.BytesIO()
                if mime_type == JPEG_MIME:
                    image.convert('RGB').save(
                        output,
                        format='JPEG',
                        quality=90,
                        optimize=True,
                    )
                else:
                    if (
                        image.mode in {'P', 'PA'}
                        or 'transparency' in image.info
                    ):
                        image = image.convert('RGBA')
                    elif image.mode not in {'RGB', 'RGBA', 'L'}:
                        image = image.convert('RGB')
                    image.info.clear()
                    image.save(output, format='PNG', optimize=True)
                sanitized = output.getvalue()
    except UploadValidationError:
        raise
    except Exception as exc:
        raise UploadValidationError('Image could not be safely re-encoded') from exc

    if _detect_mime(sanitized) != mime_type:
        raise UploadValidationError('Image sanitization produced an invalid file')
    return sanitized


def validate_and_sanitize_upload(uploaded_file) -> SanitizedUpload:
    """Validate magic bytes and size, then strip image metadata and rename."""
    if uploaded_file is None:
        raise UploadValidationError('A report file is required')

    max_bytes = getattr(settings, 'MAX_REPORT_UPLOAD_BYTES', 10 * 1024 * 1024)
    declared_size = getattr(uploaded_file, 'size', None)
    if declared_size is not None and declared_size > max_bytes:
        raise UploadValidationError('Report files must be 10 MB or smaller')

    try:
        uploaded_file.seek(0)
    except Exception:
        pass

    try:
        data = uploaded_file.read(max_bytes + 1)
    except Exception as exc:
        raise UploadValidationError('The uploaded file could not be read') from exc

    if not data or len(data) == 0:
        raise UploadValidationError('Empty files are not allowed')
    if len(data) > max_bytes:
        raise UploadValidationError('Report files must be 10 MB or smaller')

    mime_type = _detect_mime(data)
    if mime_type not in ALLOWED_MIME_TYPES:
        raise UploadValidationError(
            'Only genuine PDF, JPEG, or PNG files are accepted'
        )

    if mime_type in {JPEG_MIME, PNG_MIME}:
        data = _sanitize_image_with_pillow(data, mime_type)
        if len(data) > max_bytes:
            raise UploadValidationError('Report files must be 10 MB or smaller')

    extension = MIME_EXTENSIONS[mime_type]
    original_name = os.path.basename(str(getattr(uploaded_file, 'name', 'report')))[:255]
    return SanitizedUpload(
        content=data,
        mime_type=mime_type,
        extension=extension,
        stored_name=f'{uuid.uuid4().hex}{extension}',
        original_name=original_name or f'report{extension}',
    )


@transaction.atomic
def generate_educational_summary(
    report: MedicalReport,
    *,
    is_regeneration: bool = True,
    actor_id=None,
    actor_role: str = 'SYSTEM',
) -> MedicalReport:
    """Generate safe local text, enforcing the hard two-regeneration cap."""
    if is_regeneration and report.regeneration_count >= MAX_REGENERATIONS:
        raise RegenerationLimitExceeded('AI regeneration limit reached')

    extracted_text = ''
    try:
        report.file.open('rb')
        try:
            extracted_text = extract_report_text(report.file, report.mime_type)
        finally:
            report.file.close()
    except Exception:
        extracted_text = ''

    try:
        summary, flags = build_educational_summary(
            report.title,
            report.report_type,
            extracted_text,
            report.ai_flags if isinstance(report.ai_flags, list) else [],
        )
    except Exception:
        summary, _ = apply_clinical_safety_filter(
            'The local educational engine could not parse this file. '
            'Please review the original report with a qualified clinician.'
        )
        flags = ['AI_ENGINE_LOCAL_FALLBACK']

    if DISCLAIMER.lower() not in summary.lower():
        summary = f'{summary.rstrip()}\n\n{DISCLAIMER}'

    translations = build_educational_translations(
        report.title,
        report.report_type,
        extracted_text,
        report.ai_flags if isinstance(report.ai_flags, list) else [],
    )

    report.extracted_text = extracted_text[:MAX_TEXT_CHARS]
    report.ai_summary = summary
    report.ai_flags = list(dict.fromkeys(flags))
    report.ai_summary_translations = translations
    report.is_doctor_reviewed = False
    report.reviewed_by = None
    report.reviewed_at = None
    report.doctor_clinical_note = ''
    report.verified_by_doctor = None
    report.verified_at = None
    report.doctor_verification_note = ''
    if is_regeneration:
        report.regeneration_count += 1
    report.save(
        update_fields=[
            'extracted_text',
            'ai_summary',
            'ai_flags',
            'ai_summary_translations',
            'regeneration_count',
            'is_doctor_reviewed',
            'reviewed_by',
            'reviewed_at',
            'doctor_clinical_note',
            'verified_by_doctor',
            'verified_at',
            'doctor_verification_note',
        ]
    )

    record_audit_log(
        actor_id or report.patient.email,
        actor_role,
        'AI_SUMMARY_REGENERATED' if is_regeneration else 'AI_SUMMARY_GENERATED',
        'MedicalReport',
        {
            'report_id': str(report.id),
            'regeneration_count': report.regeneration_count,
            'flag_count': len(report.ai_flags),
        },
    )
    return report


@transaction.atomic
def create_patient_report(
    patient,
    *,
    title: str,
    report_type: str,
    uploaded_file,
    external_lab_link: str = '',
    advised_test: AdvisedLabTest | None = None,
    actor_id=None,
    actor_role: str = 'PATIENT',
) -> MedicalReport:
    sanitized = validate_and_sanitize_upload(uploaded_file)

    report = MedicalReport(
        patient=patient,
        title=title.strip()[:200],
        report_type=report_type,
        mime_type=sanitized.mime_type,
        file_size_bytes=sanitized.size,
        external_lab_link=external_lab_link or '',
    )
    report.file.save(
        sanitized.stored_name,
        ContentFile(sanitized.content),
        save=False,
    )
    report.save()

    generate_educational_summary(
        report,
        is_regeneration=False,
        actor_id=actor_id or patient.email,
        actor_role=actor_role,
    )

    if advised_test is not None:
        if advised_test.patient_id != patient.id:
            raise UploadValidationError('Advised test does not belong to this patient')
        advised_test.status = AdvisedLabTest.Status.COMPLETED
        advised_test.linked_report = report
        advised_test.save(update_fields=['status', 'linked_report'])
        record_audit_log(
            actor_id or patient.email,
            actor_role,
            'ADVISED_TEST_COMPLETED',
            'AdvisedLabTest',
            {
                'advised_test_id': str(advised_test.id),
                'report_id': str(report.id),
            },
        )

    record_audit_log(
        actor_id or patient.email,
        actor_role,
        'REPORT_UPLOADED',
        'MedicalReport',
        {
            'report_id': str(report.id),
            'report_type': report.report_type,
            'mime_type': report.mime_type,
            'file_size_bytes': report.file_size_bytes,
        },
    )
    return report


@transaction.atomic
def review_report(
    report: MedicalReport,
    doctor,
    *,
    ai_summary: str | None = None,
    doctor_clinical_note: str | None = None,
    actor_id=None,
) -> MedicalReport:
    if ai_summary is not None:
        report.ai_summary = ai_summary.strip()
    if doctor_clinical_note is not None:
        report.doctor_clinical_note = doctor_clinical_note.strip()
        report.doctor_verification_note = doctor_clinical_note.strip()
    now = timezone.now()
    report.is_doctor_reviewed = True
    report.reviewed_by = doctor
    report.reviewed_at = now
    report.verified_by_doctor = doctor
    report.verified_at = now
    report.save(
        update_fields=[
            'ai_summary',
            'doctor_clinical_note',
            'is_doctor_reviewed',
            'reviewed_by',
            'reviewed_at',
            'verified_by_doctor',
            'verified_at',
            'doctor_verification_note',
        ]
    )
    record_audit_log(
        actor_id or doctor.email,
        'DOCTOR',
        'DOCTOR_REPORT_REVIEWED',
        'MedicalReport',
        {
            'report_id': str(report.id),
            'ai_summary_edited': ai_summary is not None,
            'has_clinical_note': bool(report.doctor_clinical_note),
            'doctor_id': str(doctor.id),
        },
    )
    return report


@transaction.atomic
def verify_report(
    report: MedicalReport,
    doctor,
    *,
    ai_summary: str | None = None,
    doctor_verification_note: str | None = None,
    actor_id=None,
) -> MedicalReport:
    if ai_summary is not None:
        report.ai_summary = ai_summary.strip()
    if doctor_verification_note is not None:
        report.doctor_verification_note = doctor_verification_note.strip()
        report.doctor_clinical_note = doctor_verification_note.strip()
    now = timezone.now()
    report.verified_by_doctor = doctor
    report.verified_at = now
    report.is_doctor_reviewed = True
    report.reviewed_by = doctor
    report.reviewed_at = now
    report.save(
        update_fields=[
            'ai_summary',
            'doctor_clinical_note',
            'is_doctor_reviewed',
            'reviewed_by',
            'reviewed_at',
            'verified_by_doctor',
            'verified_at',
            'doctor_verification_note',
        ]
    )
    record_audit_log(
        actor_id or doctor.email,
        'DOCTOR',
        'DOCTOR_REPORT_VERIFIED',
        'MedicalReport',
        {
            'report_id': str(report.id),
            'ai_summary_edited': ai_summary is not None,
            'has_verification_note': bool(report.doctor_verification_note),
            'doctor_id': str(doctor.id),
        },
    )
    return report


@transaction.atomic
def create_advised_test(patient, doctor, test_name: str, *, actor_id=None):
    advised_test = AdvisedLabTest.objects.create(
        patient=patient,
        doctor=doctor,
        test_name=test_name.strip()[:200],
        status=AdvisedLabTest.Status.PENDING,
    )
    record_audit_log(
        actor_id or doctor.email,
        'DOCTOR',
        'ADVISED_TEST_CREATED',
        'AdvisedLabTest',
        {
            'advised_test_id': str(advised_test.id),
            'patient_id': str(patient.id),
            'doctor_id': str(doctor.id),
        },
    )
    return advised_test


def doctor_can_access_patient(patient_id, doctor) -> bool:
    return (
        doctor.is_active
        and doctor.verification_status == REQUIRED_VERIFICATION_STATUS
        and check_doctor_consent(patient_id, doctor.id)
    )


def patient_has_reports(patient_id) -> bool:
    """Public contract used by the consultations queue/book flow."""
    return MedicalReport.objects.filter(patient_id=patient_id).exists()

