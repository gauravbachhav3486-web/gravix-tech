"""Doctor-owned patient directory and clinical record assembly."""

from __future__ import annotations

from pathlib import Path

from django.db.models import Q

from consultations.models import ConsultationSlot, DigitalPrescription
from patients.models import PatientProfile
from patients.services import get_consented_patient_ids
from reports_ai.models import MedicalReport
from reports_ai.services import doctor_can_access_patient


def _iso(value):
    return value.isoformat() if value is not None else None


def _unpack_localized(value, language: str = 'en') -> str:
    """Return a clean string from a localized object/string for the given language."""
    if value is None or value == '':
        return ''
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        for code in (language, 'en'):
            if code in value and isinstance(value[code], str):
                return value[code]
        return ''
    if isinstance(value, (list, tuple)) and len(value) == 1:
        return str(value[0])
    return str(value)


def doctor_patient_ids(doctor) -> set[str]:
    """Patients linked to the doctor by appointment, walk-in, Rx, or active consent."""
    slot_ids = set(
        str(pid)
        for pid in ConsultationSlot.objects.filter(doctor=doctor)
        .values_list('patient_id', flat=True)
    )
    rx_ids = set(
        str(pid)
        for pid in DigitalPrescription.objects.filter(doctor=doctor)
        .values_list('patient_id', flat=True)
    )
    consent_ids = set(get_consented_patient_ids(doctor.id))
    return slot_ids | rx_ids | consent_ids


def get_doctor_patients(doctor, search: str = '') -> list[dict]:
    patient_ids = doctor_patient_ids(doctor)
    if not patient_ids:
        return []
    patients = PatientProfile.objects.filter(id__in=patient_ids, is_active=True)
    query = (search or '').strip()
    if query:
        patients = patients.filter(Q(full_name__icontains=query) | Q(phone__icontains=query))

    slots = list(
        ConsultationSlot.objects.filter(doctor=doctor, patient_id__in=patient_ids)
        .order_by('slot_time')
        .values('patient_id', 'slot_time')
    )
    prescriptions = list(
        DigitalPrescription.objects.filter(doctor=doctor, patient_id__in=patient_ids)
        .order_by('issued_at')
        .values('patient_id', 'issued_at')
    )
    visits_by_patient: dict[str, set] = {}
    last_by_patient: dict[str, object] = {}
    for row in slots:
        pid = str(row['patient_id'])
        visits_by_patient.setdefault(pid, set()).add(row['slot_time'])
        last = last_by_patient.get(pid)
        if last is None or row['slot_time'] > last:
            last_by_patient[pid] = row['slot_time']
    for row in prescriptions:
        pid = str(row['patient_id'])
        visits_by_patient.setdefault(pid, set()).add(row['issued_at'])
        last = last_by_patient.get(pid)
        if last is None or row['issued_at'] > last:
            last_by_patient[pid] = row['issued_at']

    results = []
    for patient in patients.order_by('-created_at', 'full_name'):
        pid = str(patient.id)
        visits = len(visits_by_patient.get(pid, set()))
        results.append(
            {
                'id': pid,
                'name': patient.full_name,
                'phone': patient.phone,
                'age': patient.age,
                'gender': patient.gender,
                'blood_group': patient.blood_group,
                'allergies': patient.critical_allergies,
                'total_visits': visits,
                'last_visit': _iso(last_by_patient.get(pid)),
            }
        )
    results.sort(
        key=lambda item: (item['last_visit'] or '', item['name'].lower()),
        reverse=True,
    )
    return results


def _serialize_medicine(entry) -> dict:
    if isinstance(entry, dict):
        name = str(entry.get('medicine') or entry.get('name') or entry.get('brand_name') or '').strip()
        dosage = str(entry.get('dosage') or '')
        duration = str(entry.get('duration') or entry.get('days') or '')
        timing = str(entry.get('timing') or '')
        instructions = entry.get('instructions')
        if instructions is None or instructions == '':
            instructions = entry.get('patient_instructions')
        instructions = _unpack_localized(instructions)
        generic_salt = str(entry.get('generic_salt') or '')
        return {
            'medicine': name,
            'dosage': dosage,
            'duration': duration,
            'timing': timing,
            'instructions': instructions,
            'generic_salt': generic_salt,
        }
    return {
        'medicine': str(entry),
        'dosage': '',
        'duration': '',
        'timing': '',
        'instructions': '',
        'generic_salt': '',
    }


def _serialize_prescription(rx) -> dict:
    medicines = [_serialize_medicine(item) for item in (rx.medicines or [])]
    return {
        'id': str(rx.id),
        'rx_code': rx.rx_code,
        'issued_at': _iso(rx.issued_at),
        'medical_system': rx.medical_system,
        'status': rx.status,
        'symptoms': rx.symptoms or [],
        'diagnosis_notes': rx.clinical_notes or '',
        'clinical_notes': rx.clinical_notes or '',
        'advised_tests': rx.advised_tests or [],
        'medicines': medicines,
        'dosage': '; '.join(
            f"{item['medicine']} ({item['dosage']})".strip()
            for item in medicines
            if item['medicine']
        ),
        'duration': '; '.join(
            str(item['duration'])
            for item in medicines
            if item['duration']
        ),
        'instructions': '; '.join(
            str(item['instructions'])
            for item in medicines
            if item['instructions']
        ),
    }


def _serialize_report(report) -> dict:
    file_url = f'/api/reports/{report.id}/file/'
    return {
        'id': str(report.id),
        'title': report.title,
        'file_name': Path(report.file.name).name if report.file else '',
        'report_type': report.report_type,
        'report_type_display': report.get_report_type_display(),
        'uploaded_at': _iso(report.created_at),
        'file_url': file_url,
        'preview_url': file_url,
        'plain_language_summary': report.ai_summary or '',
        'ai_summary_translations': report.ai_summary_translations or {},
        'is_doctor_reviewed': report.is_doctor_reviewed,
        'doctor_clinical_note': report.doctor_clinical_note or '',
    }


def get_doctor_patient_records(doctor, patient_id) -> dict | None:
    patient = (
        PatientProfile.objects.filter(id=patient_id, is_active=True)
        .first()
    )
    if patient is None or str(patient.id) not in doctor_patient_ids(doctor):
        return None

    slots = list(
        ConsultationSlot.objects.filter(doctor=doctor, patient=patient)
        .order_by('-slot_time')
        .values('slot_time')
    )
    prescriptions = list(
        DigitalPrescription.objects.filter(
            doctor=doctor,
            patient=patient,
            status=DigitalPrescription.Status.SIGNED,
        ).order_by('-issued_at')
    )
    visits = len({row['slot_time'] for row in slots}) or len(prescriptions)
    timestamps = [row['slot_time'] for row in slots] + [rx.issued_at for rx in prescriptions]
    last_visit = max(timestamps) if timestamps else None

    reports = []
    if doctor_can_access_patient(patient.id, doctor):
        reports = [
            _serialize_report(report)
            for report in MedicalReport.objects.filter(patient=patient).order_by('-created_at')
        ]

    return {
        'patient': {
            'id': str(patient.id),
            'name': patient.full_name,
            'age': patient.age,
            'gender': patient.gender,
            'blood_group': patient.blood_group,
            'allergies': patient.critical_allergies,
            'total_visits': visits,
            'last_visit': _iso(last_visit),
        },
        'prescriptions': [_serialize_prescription(rx) for rx in prescriptions],
        'reports': reports,
    }
