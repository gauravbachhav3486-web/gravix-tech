"""Seed strictly synthetic demo data. Safe to run repeatedly."""

from __future__ import annotations

import io
import re
import struct
import uuid
import zlib
from datetime import time, timedelta

from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageDraw

from consultations.models import (
    ConsultationSlot,
    DigitalPrescription,
    DoctorFavoriteMedicine,
    MedicineCatalog,
    generate_opd_token,
)
from consultations.services import compute_rx_hmac
from doctors.models import (
    ClinicStaff,
    ClinicWorkspace,
    DoctorProfile,
    HospitalAssociateMembership,
    HospitalOrganization,
    build_google_maps_search_url,
)
from patients.models import PatientProfile
from patients.services import grant_doctor_consent, revoke_doctor_consent
from accounts.models import Notification, PlatformUser
from accounts.notifications import (
    EVENT_TARGET_TABS,
    ROLE_EVENT_TYPES,
    canonical_recipient_email,
    sanitize_notification_params,
)
from reports_ai.ai_engine import DISCLAIMER
from reports_ai.models import AdvisedLabTest, MedicalReport
from super_admin.models import AuditLog, GrievanceTicket
from super_admin.services import record_audit_log


DOCTORS = [
    {
        'key': 'patil',
        'full_name': 'Dr. R. Patil',
        'email': 'dr.patil@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.ALLOPATHY,
        'specialty': 'Orthopaedics (MS Ortho)',
        'council_reg_no': 'MMC-2019-4821',
        'consultation_fee': '500.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'kulkarni',
        'full_name': 'Dr. S. Kulkarni',
        'email': 'dr.kulkarni@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.HOMEOPATHY,
        'specialty': 'Homeopathy (BHMS)',
        'council_reg_no': 'CCH-88412',
        'consultation_fee': '300.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'deshmukh',
        'full_name': 'Dr. A. Deshmukh',
        'email': 'dr.deshmukh@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.AYURVEDA,
        'specialty': 'Ayurveda (BAMS)',
        'council_reg_no': 'NCISM-55210',
        'consultation_fee': '350.00',
        'verification_status': DoctorProfile.VerificationStatus.PENDING,
    },
    {
        'key': 'deshpande',
        'full_name': 'Dr. Kavita Deshpande',
        'email': 'dr.kavita.deshpande@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.ALLOPATHY,
        'specialty': 'IVF & Fertility Specialist (Reproductive Medicine)',
        'council_reg_no': 'MMC-2026-7712',
        'consultation_fee': '650.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'imran',
        'full_name': 'Dr. Imran Shaikh',
        'email': 'dr.imran@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.ALLOPATHY,
        'specialty': 'Cardiologist',
        'clinic_city': 'Mumbai',
        'council_reg_no': 'MMC-2017-6042',
        'consultation_fee': '800.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'ansari',
        'full_name': 'Dr. Farah Ansari',
        'email': 'dr.ansari@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.ALLOPATHY,
        'specialty': 'Pediatrician (MD Pediatrics)',
        'clinic_city': 'Malegaon',
        'council_reg_no': 'MMC-2021-5384',
        'consultation_fee': '450.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'wagh',
        'full_name': 'Dr. Ganesh Wagh',
        'email': 'dr.wagh@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.ALLOPATHY,
        'specialty': 'General Physician (MD General Medicine)',
        'clinic_city': 'Malegaon',
        'council_reg_no': 'MMC-2018-4476',
        'consultation_fee': '400.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'pawar',
        'full_name': 'Dr. Vaishali Pawar',
        'email': 'dr.pawar@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.AYURVEDA,
        'specialty': 'Ayurveda & Panchakarma (BAMS)',
        'clinic_city': 'Malegaon',
        'council_reg_no': 'NCISM-61248',
        'consultation_fee': '350.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'joshi',
        'full_name': 'Dr. Nitin Joshi',
        'email': 'dr.joshi@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.ALLOPATHY,
        'specialty': 'General Physician & Diabetes Care (MD)',
        'clinic_city': 'Nashik',
        'council_reg_no': 'MMC-2015-3982',
        'consultation_fee': '400.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'more',
        'full_name': 'Dr. Priya More',
        'email': 'dr.more@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.ALLOPATHY,
        'specialty': 'Obstetrician & Gynecologist (MS OBGY)',
        'clinic_city': 'Nashik',
        'council_reg_no': 'MMC-2016-4120',
        'consultation_fee': '550.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'kapadnis',
        'full_name': 'Dr. Snehal Kapadnis',
        'email': 'dr.kapadnis@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.DENTISTRY,
        'specialty': 'Dental Surgeon & Implantologist (BDS, MDS)',
        'clinic_city': 'Nashik',
        'council_reg_no': 'DCI-2019-34871',
        'consultation_fee': '400.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'kale',
        'full_name': 'Dr. Anjali Kale',
        'email': 'dr.kale@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.ALLOPATHY,
        'specialty': 'Pediatrician & Child Specialist (MD)',
        'clinic_city': 'Pune',
        'council_reg_no': 'MMC-2017-4508',
        'consultation_fee': '500.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'jadhav',
        'full_name': 'Dr. Rohit Jadhav',
        'email': 'dr.jadhav@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.ALLOPATHY,
        'specialty': 'Cardiologist (DM Cardiology)',
        'clinic_city': 'Pune',
        'council_reg_no': 'MMC-2014-3726',
        'consultation_fee': '800.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'gokhale',
        'full_name': 'Dr. Manisha Gokhale',
        'email': 'dr.gokhale@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.AYURVEDA,
        'specialty': 'Ayurveda Physician (BAMS)',
        'clinic_city': 'Pune',
        'council_reg_no': 'NCISM-59837',
        'consultation_fee': '350.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'shah',
        'full_name': 'Dr. Meera Shah',
        'email': 'dr.meera.shah@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.DENTISTRY,
        'specialty': 'Dental Surgeon & Cosmetic Dentist (BDS)',
        'clinic_city': 'Mumbai',
        'council_reg_no': 'DCI-2018-33126',
        'consultation_fee': '450.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'mehta',
        'full_name': 'Dr. Arjun Mehta',
        'email': 'dr.arjun.mehta@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.ALLOPATHY,
        'specialty': 'Pediatrician (MD Pediatrics)',
        'clinic_city': 'Mumbai',
        'council_reg_no': 'MMC-2016-4219',
        'consultation_fee': '600.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'khan',
        'full_name': 'Dr. Nusrat Khan',
        'email': 'dr.nusrat.khan@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.ALLOPATHY,
        'specialty': 'Obstetrician & Gynecologist (DGO)',
        'clinic_city': 'Mumbai',
        'council_reg_no': 'MMC-2018-4655',
        'consultation_fee': '600.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'verma',
        'full_name': 'Dr. Ananya Verma',
        'email': 'dr.ananya.verma@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.ALLOPATHY,
        'specialty': 'General Physician (MD General Medicine)',
        'clinic_city': 'New Delhi',
        'council_reg_no': 'DMC-2016-20417',
        'consultation_fee': '700.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'iyer',
        'full_name': 'Dr. Rohan Iyer',
        'email': 'dr.rohan.iyer@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.ALLOPATHY,
        'specialty': 'Cardiologist (DM Cardiology)',
        'clinic_city': 'Bengaluru',
        'council_reg_no': 'KMC-2015-61204',
        'consultation_fee': '850.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
    {
        'key': 'trivedi',
        'full_name': 'Dr. Hetal Trivedi',
        'email': 'dr.hetal.trivedi@gravixhealth.demo',
        'medical_system': DoctorProfile.MedicalSystem.AYURVEDA,
        'specialty': 'Ayurveda Physician (BAMS)',
        'clinic_city': 'Ahmedabad',
        'council_reg_no': 'NCISM-64127',
        'consultation_fee': '400.00',
        'verification_status': DoctorProfile.VerificationStatus.DOCUMENTS_REVIEWED_BY_ADMIN,
    },
]

CLINICS = [
    {
        'key': 'patil',
        'doctor_key': 'patil',
        'clinic_name': 'Patil Orthopaedic Clinic',
        'slug': 'patil-orthopedic-clinic',
        'tagline': 'Orthopaedic care, recovery plans, and digital follow-ups.',
        'address': '2nd Floor, Spine & Joint Centre, FC Road, Pune',
        'state': 'Maharashtra',
        'district': 'Pune',
        'taluka': 'Haveli',
        'city': 'Pune',
        'opd_timings': 'Mon-Sat 10:00 AM - 2:00 PM; 5:00 PM - 8:00 PM',
        'consultation_fee': 500,
        'theme_color': '#0F766E',
        'clinic_upi_id': 'patilclinic@okicici',
    },
    {
        'key': 'deshpande',
        'doctor_key': 'deshpande',
        'clinic_name': 'Deshpande IVF Center',
        'slug': 'deshpande-ivf-center',
        'tagline': 'Fertility evaluation, counselling, and treatment planning.',
        'address': '3rd Floor, Sunrise Medical Plaza, Malegaon, Nashik',
        'state': 'Maharashtra',
        'district': 'Nashik',
        'taluka': 'Malegaon',
        'city': 'Malegaon',
        'opd_timings': 'Mon-Sat 9:30 AM - 1:30 PM; 4:00 PM - 7:00 PM',
        'consultation_fee': 650,
        'theme_color': '#7C3AED',
        'clinic_upi_id': 'deshpandeivf@okaxis',
    },
    {
        'key': 'kulkarni',
        'doctor_key': 'kulkarni',
        'clinic_name': 'Dr. S. Kulkarni Clinic',
        'slug': 'dr-s-kulkarni-clinic',
        'tagline': 'Homeopathy consultations and follow-up care.',
        'address': 'Gangapur Road, Nashik, Maharashtra',
        'state': 'Maharashtra',
        'district': 'Nashik',
        'taluka': 'Nashik',
        'city': 'Nashik',
        'opd_timings': 'Mon-Sat 10:00 AM - 2:00 PM; 5:00 PM - 8:00 PM',
        'consultation_fee': 300,
        'theme_color': '#16A6A1',
        'clinic_upi_id': '',
    },
    {
        'key': 'imran',
        'doctor_key': 'imran',
        'clinic_name': 'Shaikh Heart & Wellness Clinic',
        'slug': 'shaikh-heart-wellness-clinic',
        'tagline': 'Cardiac evaluation, blood pressure care, and preventive heart checkups.',
        'address': '3rd Floor, Lifeline Medical Centre, Dadar West, Mumbai',
        'state': 'Maharashtra',
        'district': 'Mumbai',
        'taluka': 'Mumbai',
        'city': 'Mumbai',
        'opd_timings': 'Mon-Sat 10:00 AM - 2:00 PM; 5:00 PM - 8:00 PM',
        'consultation_fee': 800,
        'theme_color': '#DC2626',
        'clinic_upi_id': 'shaikhheart@okhdfcbank',
    },
    {
        'key': 'ansari',
        'doctor_key': 'ansari',
        'clinic_name': 'Ansari Child Care Clinic',
        'slug': 'ansari-child-care-clinic',
        'tagline': 'Newborn care, child growth monitoring, and vaccination guidance.',
        'address': 'Near Camp Bus Stand, Malegaon Camp, Malegaon, Nashik',
        'state': 'Maharashtra',
        'district': 'Nashik',
        'taluka': 'Malegaon',
        'city': 'Malegaon',
        'opd_timings': 'Mon-Sat 10:00 AM - 1:30 PM; 5:00 PM - 8:00 PM',
        'consultation_fee': 450,
        'theme_color': '#2563EB',
        'clinic_upi_id': '',
    },
    {
        'key': 'wagh',
        'doctor_key': 'wagh',
        'clinic_name': 'Wagh Multispecialty Clinic',
        'slug': 'wagh-multispecialty-clinic',
        'tagline': 'General medicine, diabetes, and family health consultations.',
        'address': 'Shop 4, Satana Road, Malegaon, Nashik',
        'state': 'Maharashtra',
        'district': 'Nashik',
        'taluka': 'Malegaon',
        'city': 'Malegaon',
        'opd_timings': 'Mon-Sat 9:00 AM - 2:00 PM; 4:30 PM - 8:30 PM',
        'consultation_fee': 400,
        'theme_color': '#0F766E',
        'clinic_upi_id': '',
    },
    {
        'key': 'pawar',
        'doctor_key': 'pawar',
        'clinic_name': 'Pawar Ayurveda & Panchakarma Kendra',
        'slug': 'pawar-ayurveda-panchakarma-kendra',
        'tagline': 'Ayurvedic consultations, Panchakarma therapies, and lifestyle care.',
        'address': 'First Floor, Ganesh Plaza, Camp Road, Malegaon, Nashik',
        'state': 'Maharashtra',
        'district': 'Nashik',
        'taluka': 'Malegaon',
        'city': 'Malegaon',
        'opd_timings': 'Mon-Sat 9:30 AM - 1:30 PM; 4:00 PM - 7:30 PM',
        'consultation_fee': 350,
        'theme_color': '#16A34A',
        'clinic_upi_id': '',
    },
    {
        'key': 'joshi',
        'doctor_key': 'joshi',
        'clinic_name': 'Joshi Clinic & Diagnostic Centre',
        'slug': 'joshi-clinic-diagnostic-centre',
        'tagline': 'General medicine, diabetes care, and basic diagnostics under one roof.',
        'address': 'Sharanpur Road, Nashik, Maharashtra',
        'state': 'Maharashtra',
        'district': 'Nashik',
        'taluka': 'Nashik',
        'city': 'Nashik',
        'opd_timings': 'Mon-Sat 9:30 AM - 2:00 PM; 5:00 PM - 8:30 PM',
        'consultation_fee': 400,
        'theme_color': '#0D9488',
        'clinic_upi_id': 'joshiclinic@okicici',
    },
    {
        'key': 'more',
        'doctor_key': 'more',
        'clinic_name': "More Women's & Maternity Clinic",
        'slug': 'more-womens-maternity-clinic',
        'tagline': 'Pregnancy care, women’s health, and maternity consultations.',
        'address': 'College Road, Nashik, Maharashtra',
        'state': 'Maharashtra',
        'district': 'Nashik',
        'taluka': 'Nashik',
        'city': 'Nashik',
        'opd_timings': 'Mon-Sat 10:00 AM - 2:00 PM; 5:00 PM - 8:00 PM',
        'consultation_fee': 550,
        'theme_color': '#DB2777',
        'clinic_upi_id': '',
    },
    {
        'key': 'kapadnis',
        'doctor_key': 'kapadnis',
        'clinic_name': 'Kapadnis Dental Care',
        'slug': 'kapadnis-dental-care',
        'tagline': 'Preventive dentistry, root canal treatment, and dental implants.',
        'address': 'Gangapur Road, Nashik, Maharashtra',
        'state': 'Maharashtra',
        'district': 'Nashik',
        'taluka': 'Nashik',
        'city': 'Nashik',
        'opd_timings': 'Mon-Sat 10:00 AM - 2:00 PM; 5:00 PM - 8:30 PM',
        'consultation_fee': 400,
        'theme_color': '#0284C7',
        'clinic_upi_id': '',
    },
    {
        'key': 'kale',
        'doctor_key': 'kale',
        'clinic_name': 'Kale Child & Family Clinic',
        'slug': 'kale-child-family-clinic',
        'tagline': 'Child health checkups, vaccination planning, and parenting guidance.',
        'address': 'Kothrud, Pune, Maharashtra',
        'state': 'Maharashtra',
        'district': 'Pune',
        'taluka': 'Haveli',
        'city': 'Pune',
        'opd_timings': 'Mon-Sat 10:00 AM - 1:30 PM; 5:00 PM - 8:30 PM',
        'consultation_fee': 500,
        'theme_color': '#4F46E5',
        'clinic_upi_id': '',
    },
    {
        'key': 'jadhav',
        'doctor_key': 'jadhav',
        'clinic_name': 'Jadhav Heart Centre',
        'slug': 'jadhav-heart-centre',
        'tagline': 'Heart checkups, ECG review, and long-term cardiac care.',
        'address': 'Baner Road, Pune, Maharashtra',
        'state': 'Maharashtra',
        'district': 'Pune',
        'taluka': 'Haveli',
        'city': 'Pune',
        'opd_timings': 'Mon-Sat 10:00 AM - 2:00 PM; 5:00 PM - 8:00 PM',
        'consultation_fee': 800,
        'theme_color': '#B91C1C',
        'clinic_upi_id': '',
    },
    {
        'key': 'gokhale',
        'doctor_key': 'gokhale',
        'clinic_name': 'Gokhale Ayurveda Clinic',
        'slug': 'gokhale-ayurveda-clinic',
        'tagline': 'Ayurvedic consultations for digestion, immunity, and stress care.',
        'address': 'Shivajinagar, Pune, Maharashtra',
        'state': 'Maharashtra',
        'district': 'Pune',
        'taluka': 'Haveli',
        'city': 'Pune',
        'opd_timings': 'Mon-Sat 9:30 AM - 1:30 PM; 4:30 PM - 7:30 PM',
        'consultation_fee': 350,
        'theme_color': '#15803D',
        'clinic_upi_id': '',
    },
    {
        'key': 'shah',
        'doctor_key': 'shah',
        'clinic_name': 'Meera Dental Care',
        'slug': 'meera-dental-care',
        'tagline': 'Family dentistry, smile design, and painless dental procedures.',
        'address': 'Dadar West, Mumbai, Maharashtra',
        'state': 'Maharashtra',
        'district': 'Mumbai',
        'taluka': 'Mumbai',
        'city': 'Mumbai',
        'opd_timings': 'Mon-Sat 10:00 AM - 2:00 PM; 5:00 PM - 8:30 PM',
        'consultation_fee': 450,
        'theme_color': '#0369A1',
        'clinic_upi_id': '',
    },
    {
        'key': 'mehta',
        'doctor_key': 'mehta',
        'clinic_name': "Mehta Children's Clinic",
        'slug': 'mehta-childrens-clinic',
        'tagline': 'Pediatric consultations, child growth tracking, and vaccinations.',
        'address': 'Andheri West, Mumbai, Maharashtra',
        'state': 'Maharashtra',
        'district': 'Mumbai',
        'taluka': 'Mumbai',
        'city': 'Mumbai',
        'opd_timings': 'Mon-Sat 10:00 AM - 2:00 PM; 5:00 PM - 8:00 PM',
        'consultation_fee': 600,
        'theme_color': '#1D4ED8',
        'clinic_upi_id': '',
    },
    {
        'key': 'khan',
        'doctor_key': 'khan',
        'clinic_name': "Khan Women's Clinic & Maternity Centre",
        'slug': 'khan-womens-clinic-maternity-centre',
        'tagline': 'Women’s health, antenatal care, and maternity consultations.',
        'address': 'Bandra West, Mumbai, Maharashtra',
        'state': 'Maharashtra',
        'district': 'Mumbai',
        'taluka': 'Mumbai',
        'city': 'Mumbai',
        'opd_timings': 'Mon-Sat 10:00 AM - 2:00 PM; 5:00 PM - 8:00 PM',
        'consultation_fee': 600,
        'theme_color': '#BE185D',
        'clinic_upi_id': '',
    },
    {
        'key': 'verma',
        'doctor_key': 'verma',
        'clinic_name': 'Verma Family Care Clinic',
        'slug': 'verma-family-care-clinic',
        'tagline': 'General medicine, preventive health checks, and family care.',
        'address': 'B-14, Connaught Place, New Delhi',
        'state': 'Delhi',
        'district': 'New Delhi',
        'taluka': 'New Delhi',
        'city': 'New Delhi',
        'opd_timings': 'Mon-Sat 9:30 AM - 2:00 PM; 5:00 PM - 8:00 PM',
        'consultation_fee': 700,
        'theme_color': '#0F766E',
        'clinic_upi_id': 'vermafamilyclinic@okicici',
    },
    {
        'key': 'iyer',
        'doctor_key': 'iyer',
        'clinic_name': 'Iyer Heart & Vascular Centre',
        'slug': 'iyer-heart-vascular-centre',
        'tagline': 'Cardiac evaluation, ECG review, and preventive heart care.',
        'address': '12th Main Road, Indiranagar, Bengaluru',
        'state': 'Karnataka',
        'district': 'Bengaluru Urban',
        'taluka': 'Bengaluru',
        'city': 'Bengaluru',
        'opd_timings': 'Mon-Sat 10:00 AM - 2:00 PM; 5:00 PM - 8:00 PM',
        'consultation_fee': 850,
        'theme_color': '#B91C1C',
        'clinic_upi_id': 'iyerheart@okhdfcbank',
    },
    {
        'key': 'trivedi',
        'doctor_key': 'trivedi',
        'clinic_name': 'Trivedi Ayurveda & Wellness Centre',
        'slug': 'trivedi-ayurveda-wellness-centre',
        'tagline': 'Ayurvedic consultations, Panchakarma therapies, and lifestyle care.',
        'address': 'CG Road, Navrangpura, Ahmedabad',
        'state': 'Gujarat',
        'district': 'Ahmedabad',
        'taluka': 'Ahmedabad',
        'city': 'Ahmedabad',
        'opd_timings': 'Mon-Sat 9:30 AM - 1:30 PM; 4:30 PM - 7:30 PM',
        'consultation_fee': 400,
        'theme_color': '#16A34A',
        'clinic_upi_id': '',
    },
]

RECEPTIONISTS = [
    {
        'key': 'patil',
        'clinic_key': 'patil',
        'staff_name': 'Sneha Patil',
        'email': 'reception.patil@gravixhealth.demo',
        'staff_phone': '9000000401',
        'invite_code': 'GRX-1401',
    },
    {
        'key': 'deshpande',
        'clinic_key': 'deshpande',
        'staff_name': 'Rutuja Deshmukh',
        'email': 'reception.deshpande@gravixhealth.demo',
        'staff_phone': '9000000402',
        'invite_code': 'GRX-1402',
    },
]

MEDICINES = [
    # Allopathy
    ('Augmentin 625 Duo', 'Amoxicillin + Clavulanic Acid', 'TABLET', '625 mg', 'ALLOPATHY', False, False),
    ('Azithral 500', 'Azithromycin', 'TABLET', '500 mg', 'ALLOPATHY', False, False),
    ('Dolo 650', 'Paracetamol', 'TABLET', '650 mg', 'ALLOPATHY', False, False),
    ('Crocin Advance', 'Paracetamol', 'TABLET', '500 mg', 'ALLOPATHY', False, False),
    ('Pantocid DSR', 'Pantoprazole + Domperidone', 'CAPSULE', '40 mg + 30 mg', 'ALLOPATHY', False, False),
    ('Telma 40', 'Telmisartan', 'TABLET', '40 mg', 'ALLOPATHY', False, False),
    ('Atorva 10', 'Atorvastatin', 'TABLET', '10 mg', 'ALLOPATHY', False, False),
    ('Glycomet 500', 'Metformin', 'TABLET', '500 mg', 'ALLOPATHY', False, False),
    ('Amoxyclav Dry Syrup', 'Amoxicillin + Clavulanic Acid', 'SYRUP', '228.5 mg/5 ml', 'ALLOPATHY', False, True),
    ('Cetirizine Syrup', 'Cetirizine', 'SYRUP', '5 mg/5 ml', 'ALLOPATHY', False, True),
    ('Moxiforce 400', 'Moxifloxacin', 'TABLET', '400 mg', 'ALLOPATHY', True, False),
    ('Tramazac 50', 'Tramadol', 'CAPSULE', '50 mg', 'ALLOPATHY', True, False),
    ('Insulin Human Actrapid', 'Insulin Human', 'INJECTION', '100 IU/ml', 'ALLOPATHY', False, False),
    ('Levocet 5', 'Levocetirizine', 'TABLET', '5 mg', 'ALLOPATHY', False, False),
    ('Ecosprin 75', 'Aspirin', 'TABLET', '75 mg', 'ALLOPATHY', False, False),
    # Ayurveda
    ('Ashwagandha Capsule', 'Withania somnifera', 'CAPSULE', '500 mg', 'AYURVEDA', False, False),
    ('Brahmi Vati', 'Bacopa monnieri', 'TABLET', '250 mg', 'AYURVEDA', False, False),
    ('Giloy Ghan Vati', 'Tinospora cordifolia', 'TABLET', '500 mg', 'AYURVEDA', False, False),
    ('Tulsi Ark Drops', 'Ocimum sanctum', 'DROPS', '10 ml', 'AYURVEDA', False, True),
    ('Shatavari Syrup', 'Asparagus racemosus', 'SYRUP', '200 ml', 'AYURVEDA', False, False),
    ('Triphala Capsule', 'Terminalia chebula + Terminalia bellirica + Emblica officinalis', 'CAPSULE', '500 mg', 'AYURVEDA', False, False),
    ('Chyawanprash Special', 'Emblica officinalis + herbal blend', 'SYRUP', '500 g', 'AYURVEDA', False, True),
    # Homeopathy
    ('Arnica Montana 30C', 'Arnica montana', 'DROPS', '30C', 'HOMEOPATHY', False, True),
    ('Nux Vomica 30C', 'Strychnos nux-vomica', 'DROPS', '30C', 'HOMEOPATHY', False, False),
    ('Belladonna 30C', 'Atropa belladonna', 'DROPS', '30C', 'HOMEOPATHY', False, False),
    ('Rhus Tox 30C', 'Toxicodendron pubescens', 'DROPS', '30C', 'HOMEOPATHY', False, False),
    ('Bryonia Alba 30C', 'Bryonia alba', 'DROPS', '30C', 'HOMEOPATHY', False, False),
    ('Calendula Q', 'Calendula officinalis', 'DROPS', 'Q', 'HOMEOPATHY', False, False),
    ('Camphora 1M', 'Cinnamomum camphora', 'DROPS', '1M', 'HOMEOPATHY', False, False),
    # Dental
    ('Amoxyclav 625', 'Amoxicillin + Clavulanic Acid', 'TABLET', '625 mg', 'DENTAL', False, False),
    ('Metrogyl 400', 'Metronidazole', 'TABLET', '400 mg', 'DENTAL', False, False),
    ('Zerodol-SP', 'Aceclofenac + Paracetamol + Serratiopeptidase', 'TABLET', '100 mg + 325 mg + 15 mg', 'DENTAL', False, False),
    ('Doxy 100', 'Doxycycline', 'CAPSULE', '100 mg', 'DENTAL', False, False),
    ('Clindamycin 300', 'Clindamycin', 'CAPSULE', '300 mg', 'DENTAL', False, False),
    ('Ibugesic 400', 'Ibuprofen', 'TABLET', '400 mg', 'DENTAL', False, False),
]

PATIENTS = [
    {
        'key': 'aarav',
        'full_name': 'Aarav Kulkarni',
        'email': 'aarav.kulkarni@gravixhealth.demo',
        'phone': '9823011223',
        'blood_group': 'O+',
        'critical_allergies': 'Penicillin',
        'emergency_contact_name': 'Synthetic Contact A',
        'emergency_contact_phone': '9000000102',
        'emergency_token': 'GRX-EMG-AARAV-2026',
        'age': 34,
        'gender': 'Male',
    },
    {
        'key': 'meera',
        'full_name': 'Meera Joshi',
        'email': 'meera.joshi@gravixhealth.demo',
        'phone': '9000000201',
        'blood_group': 'B+',
        'critical_allergies': 'None',
        'emergency_contact_name': 'Synthetic Contact B',
        'emergency_contact_phone': '9000000202',
        'age': 29,
        'gender': 'Female',
    },
]


def _pdf_escape(value):
    return value.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')


def _build_synthetic_lab_pdf(lines):
    content_lines = [b'BT', b'/F1 12 Tf', b'72 760 Td', b'14 TL']
    for line in lines:
        content_lines.append(f'({_pdf_escape(line)}) Tj'.encode('latin-1'))
        content_lines.append(b'T*')
    content_lines.append(b'ET')
    stream = b'\n'.join(content_lines)

    objects = [
        b'<< /Type /Catalog /Pages 2 0 R >>',
        b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        (
            b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] '
            b'/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>'
        ),
        (
            b'<< /Length ' + str(len(stream)).encode('ascii') + b' >>\nstream\n'
            + stream + b'\nendstream'
        ),
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ]

    pdf = bytearray(b'%PDF-1.4\n')
    offsets = [0]
    for index, body in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf.extend(f'{index} 0 obj\n'.encode('ascii'))
        pdf.extend(body)
        pdf.extend(b'\nendobj\n')

    xref_offset = len(pdf)
    pdf.extend(f'xref\n0 {len(objects) + 1}\n'.encode('ascii'))
    pdf.extend(b'0000000000 65535 f \n')
    for offset in offsets[1:]:
        pdf.extend(f'{offset:010d} 00000 n \n'.encode('ascii'))
    pdf.extend(
        f'trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n'.encode('ascii')
    )
    pdf.extend(f'startxref\n{xref_offset}\n%%EOF\n'.encode('ascii'))
    return bytes(pdf)


def _png_chunk(chunk_type, payload):
    checksum = zlib.crc32(chunk_type + payload) & 0xffffffff
    return (
        struct.pack('>I', len(payload))
        + chunk_type
        + payload
        + struct.pack('>I', checksum)
    )


def _build_synthetic_png():
    width = height = 8
    raw_rows = b''.join(
        b'\x00' + (b'\x20\x40\x80' * width)
        for _ in range(height)
    )
    return (
        b'\x89PNG\r\n\x1a\n'
        + _png_chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))
        + _png_chunk(b'IDAT', zlib.compress(raw_rows, 9))
        + _png_chunk(b'IEND', b'')
    )


def _image_bytes(image):
    buffer = io.BytesIO()
    image.save(buffer, format='PNG')
    return buffer.getvalue()


def _build_signature_png(doctor_name):
    image = Image.new('RGBA', (640, 220), (255, 255, 255, 0))
    draw = ImageDraw.Draw(image)
    draw.line(
        [(70, 150), (170, 95), (235, 145), (330, 70), (430, 145), (555, 85)],
        fill=(20, 45, 78, 230),
        width=6,
        joint='curve',
    )
    draw.line([(90, 185), (545, 185)], fill=(20, 45, 78, 180), width=3)
    draw.text((92, 195), f'{doctor_name} • Digitally signed', fill=(20, 45, 78, 230))
    return _image_bytes(image)


def _build_stamp_png(clinic_name, city):
    image = Image.new('RGBA', (360, 360), (255, 255, 255, 0))
    draw = ImageDraw.Draw(image)
    draw.ellipse((12, 12, 348, 348), outline=(15, 118, 110, 235), width=10)
    draw.ellipse((48, 48, 312, 312), outline=(15, 118, 110, 180), width=4)
    draw.text((102, 125), 'GRAVIX TECH', fill=(15, 118, 110, 235))
    draw.text((80, 165), clinic_name[:30], fill=(15, 118, 110, 235))
    draw.text((150, 205), city or 'INDIA', fill=(15, 118, 110, 235))
    draw.text((120, 240), 'VERIFIED CLINIC', fill=(15, 118, 110, 235))
    return _image_bytes(image)


def _seed_clinic_assets(workspace):
    changed = False
    if not workspace.signature_file:
        workspace.signature_file.save(
            f'signature-{workspace.slug}.png',
            ContentFile(_build_signature_png(workspace.doctor.full_name)),
            save=False,
        )
        workspace.signature_mime_type = 'image/png'
        changed = True
    if not workspace.stamp_file:
        workspace.stamp_file.save(
            f'stamp-{workspace.slug}.png',
            ContentFile(_build_stamp_png(workspace.clinic_name, workspace.city)),
            save=False,
        )
        workspace.stamp_mime_type = 'image/png'
        changed = True
    if changed:
        workspace.save()


def _ensure_slot(patient, doctor, booking_mode, defaults, hospital=None):
    slot = (
        ConsultationSlot.objects.filter(
            patient=patient,
            doctor=doctor,
            booking_mode=booking_mode,
            hospital=hospital,
        )
        .order_by('created_at')
        .first()
    )
    if slot is not None:
        for field, value in defaults.items():
            setattr(slot, field, value)
        slot.save()
        return slot, False
    return (
        ConsultationSlot.objects.create(
            patient=patient,
            doctor=doctor,
            booking_mode=booking_mode,
            token_number=generate_opd_token(doctor, defaults.get('slot_time')),
            hospital=hospital,
            **defaults,
        ),
        True,
    )


def _seed_role_notifications(patient, doctor):
    notifications = [
        {
            'role': 'PATIENT',
            'event_type': 'APPOINTMENT_BOOKED',
            'recipient_email': patient.email,
            'recipient_profile_id': patient.id,
            'params': {
                'doctor_name': 'Dr. R. Patil',
                'patient_name': patient.full_name,
                'clinic_name': 'Patil Orthopedic Clinic',
            },
        },
        {
            'role': 'PATIENT',
            'event_type': 'TOKEN_ISSUED',
            'recipient_email': patient.email,
            'recipient_profile_id': patient.id,
            'params': {
                'doctor_name': 'Dr. R. Patil',
                'patient_name': patient.full_name,
                'clinic_name': 'Patil Orthopedic Clinic',
                'token': 'OPD-14',
            },
        },
        {
            'role': 'PATIENT',
            'event_type': 'RX_ISSUED',
            'recipient_email': patient.email,
            'recipient_profile_id': patient.id,
            'params': {
                'doctor_name': 'Dr. R. Patil',
                'patient_name': patient.full_name,
                'case_id': 'GRX-RX-2026-AARAV-01',
            },
        },
        {
            'role': 'PATIENT',
            'event_type': 'REFUND_UPDATED',
            'recipient_email': patient.email,
            'recipient_profile_id': patient.id,
            'params': {
                'amount': '₹500',
                'reason': '48-hour refund completed',
                'case_id': 'GRX-REF-2026-01',
            },
        },
        {
            'role': 'PATIENT',
            'event_type': 'EMERGENCY_QR_ACCESSED',
            'recipient_email': patient.email,
            'recipient_profile_id': patient.id,
            'params': {
                'reason': 'Emergency QR scanned at front desk',
                'clinic_name': 'Patil Orthopedic Clinic',
            },
        },
        {
            'role': 'DOCTOR',
            'event_type': 'APPOINTMENT_BOOKED',
            'recipient_email': doctor.email,
            'recipient_profile_id': doctor.id,
            'params': {
                'patient_name': patient.full_name,
                'clinic_name': 'Patil Orthopedic Clinic',
                'case_id': 'APT-2026-01',
            },
        },
        {
            'role': 'DOCTOR',
            'event_type': 'REPORT_UPLOADED',
            'recipient_email': doctor.email,
            'recipient_profile_id': doctor.id,
            'params': {
                'patient_name': patient.full_name,
                'reason': 'CBC Lab Report',
                'case_id': 'RPT-2026-01',
            },
        },
        {
            'role': 'DOCTOR',
            'event_type': 'DOCTOR_VERIFIED',
            'recipient_email': doctor.email,
            'recipient_profile_id': doctor.id,
            'params': {
                'reason': 'Council shield verified',
                'clinic_name': 'Patil Orthopedic Clinic',
            },
        },
        {
            'role': 'DOCTOR',
            'event_type': 'TRIAL_REMINDER',
            'recipient_email': doctor.email,
            'recipient_profile_id': doctor.id,
            'params': {
                'reason': 'Clinic Pro trial ends in 3 days',
                'amount': '₹299/mo',
            },
        },
        {
            'role': 'DOCTOR',
            'event_type': 'UPI_PAYMENT_RECEIVED',
            'recipient_email': doctor.email,
            'recipient_profile_id': doctor.id,
            'params': {
                'amount': '₹500',
                'patient_name': patient.full_name,
                'clinic_name': 'Patil Orthopedic Clinic',
            },
        },
        {
            'role': 'RECEPTIONIST',
            'event_type': 'TOKEN_ISSUED',
            'recipient_email': 'reception.patil@gravixhealth.demo',
            'clinic_slug': 'patil-orthopedic-clinic',
            'params': {
                'patient_name': patient.full_name,
                'clinic_name': 'Patil Orthopedic Clinic',
                'token': 'OPD-14',
            },
        },
        {
            'role': 'RECEPTIONIST',
            'event_type': 'UPI_PAYMENT_RECEIVED',
            'recipient_email': 'reception.patil@gravixhealth.demo',
            'clinic_slug': 'patil-orthopedic-clinic',
            'params': {
                'amount': '₹500',
                'patient_name': patient.full_name,
                'clinic_name': 'Patil Orthopedic Clinic',
            },
        },
        {
            'role': 'RECEPTIONIST',
            'event_type': 'APPOINTMENT_BOOKED',
            'recipient_email': 'reception.patil@gravixhealth.demo',
            'clinic_slug': 'patil-orthopedic-clinic',
            'params': {
                'patient_name': patient.full_name,
                'clinic_name': 'Patil Orthopedic Clinic',
                'reason': 'In-Clinic schedule updated',
            },
        },
        {
            'role': 'SUPER_ADMIN',
            'event_type': 'CERT_PENDING_REVIEW',
            'recipient_email': 'admin@gravixhealth.demo',
            'params': {
                'doctor_name': 'Dr. S. Kulkarni',
                'reason': 'Council registration pending review',
                'case_id': 'CERT-2026-02',
            },
        },
        {
            'role': 'SUPER_ADMIN',
            'event_type': 'REFUND_UPDATED',
            'recipient_email': 'admin@gravixhealth.demo',
            'params': {
                'amount': '₹500',
                'reason': '48-hour refund SLA escalation',
                'case_id': 'GRX-REF-2026-02',
            },
        },
        {
            'role': 'SUPER_ADMIN',
            'event_type': 'GRIEVANCE_UPDATED',
            'recipient_email': 'admin@gravixhealth.demo',
            'params': {
                'reason': 'Grievance ticket opened',
                'case_id': 'GRV-2026-01',
            },
        },
    ]
    for index, spec in enumerate(notifications):
        notification_id = uuid.uuid5(
            uuid.NAMESPACE_DNS,
            f'gravix.notification.{spec["role"]}.{spec["event_type"]}.{index}',
        )
        role = spec['role']
        event_type = spec['event_type']
        if event_type not in ROLE_EVENT_TYPES[role]:
            raise ValueError(f'Event {event_type} is not allowed for role {role}')
        Notification.objects.get_or_create(
            id=notification_id,
            defaults={
                'role': role,
                'event_type': event_type,
                'recipient_email': canonical_recipient_email(spec.get('recipient_email', '')),
                'recipient_profile_id': spec.get('recipient_profile_id'),
                'clinic_slug': spec.get('clinic_slug', ''),
                'params': sanitize_notification_params(spec.get('params', {})),
                'target_tab': EVENT_TARGET_TABS[role][event_type],
            },
        )


def _qualification_from_specialty(specialty):
    text = (specialty or '').strip()
    if not text:
        return ''
    match = re.search(r'\(([^()]*)\)\s*$', text)
    degree_markers = (
        'MS',
        'MD',
        'DM',
        'BAMS',
        'BHMS',
        'BDS',
        'MDS',
        'DGO',
        'DNB',
        'MBBS',
    )
    if match and any(marker in match.group(1) for marker in degree_markers):
        return match.group(1).strip()[:150]
    return text[:150]


class Command(BaseCommand):
    help = 'Seed synthetic doctors, patients, consent, grievances, and audit logs.'

    @transaction.atomic
    def handle(self, *args, **options):
        doctors = {}
        for doctor_index, data in enumerate(DOCTORS, start=1):
            key = data['key']
            defaults = {field: value for field, value in data.items() if field not in {'key', 'email'}}
            defaults.setdefault(
                'qualification',
                _qualification_from_specialty(defaults.get('specialty', '')),
            )
            defaults.setdefault(
                'phone_number',
                f'9000001{doctor_index:03d}',
            )
            doctor, created = DoctorProfile.objects.update_or_create(
                email=data['email'],
                defaults=defaults,
            )
            doctors[key] = doctor
            state = 'created' if created else 'updated'
            self.stdout.write(f'Doctor {doctor.full_name} {state}')

        patients = {}
        for data in PATIENTS:
            key = data['key']
            defaults = {field: value for field, value in data.items() if field not in {'key', 'email'}}
            patient, created = PatientProfile.objects.update_or_create(
                email=data['email'],
                defaults=defaults,
            )
            patients[key] = patient
            state = 'created' if created else 'updated'
            self.stdout.write(f'Patient {patient.full_name} {state}')

        # Seed PlatformUsers for Authentication
        default_password = 'GravixDemo@2026'
        for key, doctor in doctors.items():
            user, created = PlatformUser.objects.update_or_create(
                email=doctor.email,
                defaults={
                    'role': PlatformUser.Role.DOCTOR,
                    'linked_doctor': doctor,
                    'is_active': True,
                },
            )
            if created or not user.password_hash:
                user.set_password(default_password)
                user.save()
            demo_email = doctor.email.replace('gravixhealth.demo', 'demo.gravix')
            demo_user, _ = PlatformUser.objects.update_or_create(
                email=demo_email,
                defaults={
                    'role': PlatformUser.Role.DOCTOR,
                    'linked_doctor': doctor,
                    'is_active': True,
                },
            )
            if not demo_user.password_hash:
                demo_user.set_password(default_password)
                demo_user.save()

        PlatformUser.objects.filter(phone_number='9823011223').update(phone_number=None)

        for key, patient in patients.items():
            user, created = PlatformUser.objects.update_or_create(
                email=patient.email,
                defaults={
                    'role': PlatformUser.Role.PATIENT,
                    'linked_patient': patient,
                    'is_active': True,
                    'phone_number': None,
                },
            )
            if created or not user.password_hash:
                user.set_password(default_password)
                user.save()
            demo_email = patient.email.replace('gravixhealth.demo', 'demo.gravix')
            demo_defaults = {
                'role': PlatformUser.Role.PATIENT,
                'linked_patient': patient,
                'is_active': True,
                'phone_number': None,
            }
            if key == 'aarav':
                demo_defaults['phone_number'] = '9823011223'
            demo_user, _ = PlatformUser.objects.update_or_create(
                email=demo_email,
                defaults=demo_defaults,
            )
            if not demo_user.password_hash:
                demo_user.set_password(default_password)
                demo_user.save()

        sunita, sunita_created = PatientProfile.objects.update_or_create(
            email='sunita.kulkarni@gravixhealth.demo',
            defaults={
                'full_name': 'Sunita Kulkarni',
                'phone': '9000000301',
                'blood_group': 'A+',
                'critical_allergies': 'Sulfa drugs',
                'emergency_contact_name': 'Aarav Kulkarni',
                'emergency_contact_phone': '9000000101',
                'guardian': patients['aarav'],
                'relationship_label': PatientProfile.RelationshipLabel.MOTHER,
                'age': 56,
                'gender': 'Female',
                'emergency_token': 'GRX-EMG-SUNITA-2026',
                'is_active': True,
            },
        )
        self.stdout.write(f'Family dependent {sunita.full_name} created={sunita_created}')

        tanmay_email = 'tanmay.kulkarni@gravixhealth.demo'
        PatientProfile.objects.filter(
            guardian=patients['aarav'],
            full_name__iexact='Tanmay',
        ).exclude(email=tanmay_email).delete()
        tanmay, tanmay_created = PatientProfile.objects.update_or_create(
            email=tanmay_email,
            defaults={
                'full_name': 'Tanmay Kulkarni',
                'phone': '',
                'blood_group': 'B+',
                'critical_allergies': 'Peanuts',
                'emergency_contact_name': 'Aarav Kulkarni',
                'emergency_contact_phone': '9000000101',
                'guardian': patients['aarav'],
                'relationship_label': PatientProfile.RelationshipLabel.CHILD,
                'age': 8,
                'gender': 'Male',
                'emergency_token': 'GRX-EMG-TANMAY-2026',
                'is_active': True,
            },
        )
        self.stdout.write(f'Family dependent {tanmay.full_name} created={tanmay_created}')

        for admin_email in ['admin@gravixhealth.demo', 'admin@demo.gravix']:
            admin_user, _ = PlatformUser.objects.update_or_create(
                email=admin_email,
                defaults={
                    'role': PlatformUser.Role.SUPER_ADMIN,
                    'is_active': True,
                },
            )
            if not admin_user.password_hash:
                admin_user.set_password(default_password)
                admin_user.save()
        self.stdout.write('Platform users and credentials seeded')

        clinics = {}
        for data in CLINICS:
            key = data['key']
            doctor = doctors[data['doctor_key']]
            defaults = {field: value for field, value in data.items() if field not in {'key', 'doctor_key'}}
            defaults['google_maps_url'] = build_google_maps_search_url(
                data['clinic_name'],
                data['address'],
                data['city'],
                data['state'],
            )
            workspace, created = ClinicWorkspace.objects.update_or_create(
                doctor=doctor,
                defaults=defaults,
            )
            clinics[key] = workspace
            state = 'created' if created else 'updated'
            self.stdout.write(f'Clinic {workspace.clinic_name} {state}')
            _seed_clinic_assets(workspace)

        medicine_catalog = {}
        for (
            brand_name,
            generic_salt,
            dosage_form,
            default_strength,
            medical_system,
            is_schedule_x,
            is_pediatric_friendly,
        ) in MEDICINES:
            medicine, _ = MedicineCatalog.objects.update_or_create(
                brand_name=brand_name,
                default_strength=default_strength,
                medical_system=medical_system,
                defaults={
                    'generic_salt': generic_salt,
                    'dosage_form': dosage_form,
                    'default_dosage': '1-0-1',
                    'default_duration': '5',
                    'default_instructions': 'After Food',
                    'regulatory_authority': (
                        'AYUSH Govt' if medical_system != 'ALLOPATHY' else 'CDSCO India'
                    ),
                    'is_registered': True,
                    'is_schedule_x': is_schedule_x,
                    'is_pediatric_friendly': is_pediatric_friendly,
                    'is_active': True,
                },
            )
            medicine_catalog[brand_name] = medicine
        from consultations.registered_medicines_seed import seed_registered_medicines

        seeded_count, _ = seed_registered_medicines()
        medicine_catalog = {
            medicine.brand_name: medicine
            for medicine in MedicineCatalog.objects.filter(is_registered=True)
        }
        self.stdout.write(
            f'Medicine catalog seeded ({seeded_count} registered items, '
            f'{len(medicine_catalog)} active in database)'
        )

        favorite_defaults = [
            ('Dolo 650', '1-0-1', 'After Food', '5'),
            ('Augmentin 625 Duo', '1-1-1', 'After Food', '5'),
            ('Pantocid DSR', '1-0-0', 'Before breakfast', '10'),
        ]
        for brand_name, frequency, timing, duration in favorite_defaults:
            medicine = medicine_catalog.get(brand_name)
            if medicine is None:
                continue
            DoctorFavoriteMedicine.objects.update_or_create(
                doctor=doctors['patil'],
                medicine=medicine,
                defaults={
                    'default_frequency': frequency,
                    'default_timing': timing,
                    'default_duration': duration,
                },
            )
        self.stdout.write('Doctor favorite medicines seeded')

        for data in RECEPTIONISTS:
            clinic = clinics[data['clinic_key']]
            user, created = PlatformUser.objects.update_or_create(
                email=data['email'],
                defaults={
                    'role': PlatformUser.Role.RECEPTIONIST,
                    'linked_doctor': clinic.doctor,
                    'phone_number': data['staff_phone'],
                    'is_active': True,
                },
            )
            if created or not user.password_hash:
                user.set_password(default_password)
                user.save()
            staff, staff_created = ClinicStaff.objects.update_or_create(
                user=user,
                defaults={
                    'clinic_workspace': clinic,
                    'staff_name': data['staff_name'],
                    'staff_phone': data['staff_phone'],
                    'invite_code': data['invite_code'],
                    'clinic_closing_time': time(21, 0),
                    'desk_takeover_by_doctor': False,
                    'is_active': True,
                },
            )
            state = 'created' if staff_created else 'updated'
            self.stdout.write(f'Receptionist {staff.staff_name} {state}')

        aarav = patients['aarav']
        patil = doctors['patil']
        kulkarni = doctors['kulkarni']
        deshpande = doctors['deshpande']

        consent, created = grant_doctor_consent(aarav, patil)
        if revoke_doctor_consent(aarav, kulkarni):
            self.stdout.write('Revoked any stale Aarav -> Kulkarni demo consent')
        consent_state = 'created' if created else 'already active'
        self.stdout.write(f'Consent Aarav -> Dr. R. Patil {consent_state}')

        GrievanceTicket.objects.update_or_create(
            ticket_code='GRX-CMP-2026-01',
            defaults={
                'direction': GrievanceTicket.Direction.PATIENT_TO_DOCTOR,
                'patient': aarav,
                'doctor': kulkarni,
                'category': 'OVERCHARGING_FEE_DISPUTE',
                'description': (
                    'Synthetic demo complaint: consultation fee shown in the demo flow '
                    'did not match the simulated payment sheet.'
                ),
                'status': GrievanceTicket.Status.OPEN,
                'admin_note': '',
            },
        )
        GrievanceTicket.objects.update_or_create(
            ticket_code='GRX-CMP-2026-02',
            defaults={
                'direction': GrievanceTicket.Direction.DOCTOR_TO_PATIENT,
                'patient': patients['meera'],
                'doctor': patil,
                'category': 'REPEATED_SLOT_NO_SHOW',
                'description': (
                    'Synthetic demo notice: patient missed two simulated 15-minute '
                    'teleconsultation slots without cancellation.'
                ),
                'status': GrievanceTicket.Status.OPEN,
                'admin_note': '',
            },
        )
        self.stdout.write('Two synthetic grievance tickets ready')

        lab_pdf = _build_synthetic_lab_pdf(
            [
                'GRAVIX HEALTH SYNTHETIC LAB REPORT',
                'Patient: Aarav Kulkarni',
                'Hemoglobin: 13.8 g/dL (13.0-17.0)',
                'Vitamin D: 12 ng/mL (reference range unreadable)',
                'Fasting Glucose: 98 mg/dL (70-100)',
                'Synthetic demo data only. Not a real medical record.',
            ]
        )
        lab_summary = (
            'Educational summary for Blood Test Nov2026 (lab report). '
            'Structured lab values were detected, including Vitamin D. '
            'The printed Vitamin D reference range was unreadable on the '
            'synthetic scan. A qualified clinician should interpret this '
            f'result in context.\n\n{DISCLAIMER}'
        )
        lab_report, lab_created = MedicalReport.objects.get_or_create(
            patient=aarav,
            title='Blood Test Nov2026',
            report_type=MedicalReport.ReportType.LAB_REPORT,
            defaults={
                'mime_type': 'application/pdf',
                'file_size_bytes': len(lab_pdf),
                'extracted_text': (
                    'Hemoglobin 13.8 g/dL. Vitamin D 12 ng/mL. '
                    'Fasting Glucose 98 mg/dL. Vitamin D reference range unreadable.'
                ),
                'ai_summary': lab_summary,
                'ai_flags': ['UNREADABLE_REGION: Vitamin D reference range'],
            },
        )
        if lab_created or not lab_report.file:
            lab_report.file.save(
                'Blood_Test_Nov2026.pdf',
                ContentFile(lab_pdf),
                save=False,
            )
            lab_report.mime_type = 'application/pdf'
            lab_report.file_size_bytes = len(lab_pdf)
            lab_report.save(update_fields=['file', 'mime_type', 'file_size_bytes'])
        lab_report.extracted_text = (
            'Hemoglobin 13.8 g/dL. Vitamin D 12 ng/mL. '
            'Fasting Glucose 98 mg/dL. Vitamin D reference range unreadable.'
        )
        lab_report.ai_summary = lab_summary
        lab_report.ai_flags = ['UNREADABLE_REGION: Vitamin D reference range']
        lab_report.save(
            update_fields=['extracted_text', 'ai_summary', 'ai_flags']
        )
        lab_verification_note = (
            'Synthetic clinician verification: the printed Vitamin D reference '
            'range is unreadable, so repeat testing is advised if clinically '
            'indicated. Hemoglobin and fasting glucose remain within the '
            'synthetic reference ranges.'
        )
        lab_verified_at = timezone.now()
        lab_report.is_doctor_reviewed = True
        lab_report.reviewed_by = patil
        lab_report.reviewed_at = lab_verified_at
        lab_report.doctor_clinical_note = lab_verification_note
        lab_report.verified_by_doctor = patil
        lab_report.verified_at = lab_verified_at
        lab_report.doctor_verification_note = lab_verification_note
        lab_report.save(
            update_fields=[
                'is_doctor_reviewed',
                'reviewed_by',
                'reviewed_at',
                'doctor_clinical_note',
                'verified_by_doctor',
                'verified_at',
                'doctor_verification_note',
            ]
        )

        thyroid_pdf = _build_synthetic_lab_pdf(
            [
                'Patient: Sunita Kulkarni',
                'Thyroid Panel',
                'TSH 6.2 mIU/L.',
                'T4 Free 18.4 pmol/L.',
                'Thyroid antibodies negative.',
                'Educational supplement only. A qualified clinician should interpret this result in context.',
            ]
        )
        thyroid_summary = (
            'Educational thyroid panel summary for Thyroid_Panel_Sunita. '
            'Automated interpretation is unavailable in this local demonstration. '
            'A qualified clinician should review this result in context.\n\n{DISCLAIMER}'
        )
        thyroid_report, thyroid_created = MedicalReport.objects.get_or_create(
            patient=sunita,
            title='Thyroid_Panel_Sunita',
            report_type=MedicalReport.ReportType.LAB_REPORT,
            defaults={
                'mime_type': 'application/pdf',
                'file_size_bytes': len(thyroid_pdf),
                'extracted_text': (
                    'Thyroid panel for Sunita Kulkarni. TSH 6.2 mIU/L. '
                    'T4 Free 18.4 pmol/L. Thyroid antibodies negative.'
                ),
                'ai_summary': thyroid_summary,
                'ai_flags': ['UNREADABLE_REGION: Thyroid panel reference range'],
            },
        )
        if thyroid_created or not thyroid_report.file:
            thyroid_report.file.save(
                'Thyroid_Panel_Sunita.pdf',
                ContentFile(thyroid_pdf),
                save=False,
            )
            thyroid_report.mime_type = 'application/pdf'
            thyroid_report.file_size_bytes = len(thyroid_pdf)
            thyroid_report.save(update_fields=['file', 'mime_type', 'file_size_bytes'])
        thyroid_report.extracted_text = (
            'Thyroid panel for Sunita Kulkarni. TSH 6.2 mIU/L. '
            'T4 Free 18.4 pmol/L. Thyroid antibodies negative.'
        )
        thyroid_report.ai_summary = thyroid_summary
        thyroid_report.ai_flags = ['UNREADABLE_REGION: Thyroid panel reference range']
        thyroid_report.save(
            update_fields=['extracted_text', 'ai_summary', 'ai_flags']
        )

        xray_png = _build_synthetic_png()
        xray_summary = (
            'Educational image note for Knee X-Ray AP (X-ray image). '
            'Automated pixel interpretation is not available in this local '
            'demonstration. A qualified clinician should review the original '
            f'image directly.\n\n{DISCLAIMER}'
        )
        xray_report, xray_created = MedicalReport.objects.get_or_create(
            patient=aarav,
            title='Knee X-Ray AP',
            report_type=MedicalReport.ReportType.XRAY_IMAGE,
            defaults={
                'mime_type': 'image/png',
                'file_size_bytes': len(xray_png),
                'ai_summary': xray_summary,
                'ai_flags': ['IMAGE_REQUIRES_CLINICAL_REVIEW'],
            },
        )
        if xray_created or not xray_report.file:
            xray_report.file.save(
                'Knee_XRay_AP.png',
                ContentFile(xray_png),
                save=False,
            )
            xray_report.mime_type = 'image/png'
            xray_report.file_size_bytes = len(xray_png)
            xray_report.save(update_fields=['file', 'mime_type', 'file_size_bytes'])
        xray_report.ai_summary = xray_summary
        xray_report.ai_flags = ['IMAGE_REQUIRES_CLINICAL_REVIEW']
        xray_report.save(update_fields=['ai_summary', 'ai_flags'])

        tanmay_pdf = _build_synthetic_lab_pdf(
            [
                'GRAVIX HEALTH SYNTHETIC LAB REPORT',
                'Patient: Tanmay Kulkarni',
                'Hemoglobin: 11.2 g/dL (11.0-14.0)',
                'Serum Ferritin: 14 ng/mL (15-150)',
                'Pediatric screening panel. Synthetic demo data only.',
            ]
        )
        tanmay_summary = (
            'Educational summary for Pediatric_Screening_Tanmay (lab report). '
            'Structured pediatric lab values were detected, including ferritin. '
            'A qualified clinician should interpret this result in context.\n\n'
            f'{DISCLAIMER}'
        )
        tanmay_report, tanmay_report_created = MedicalReport.objects.get_or_create(
            patient=tanmay,
            title='Pediatric_Screening_Tanmay',
            report_type=MedicalReport.ReportType.LAB_REPORT,
            defaults={
                'mime_type': 'application/pdf',
                'file_size_bytes': len(tanmay_pdf),
                'extracted_text': (
                    'Hemoglobin 11.2 g/dL. Serum Ferritin 14 ng/mL. '
                    'Pediatric screening panel.'
                ),
                'ai_summary': tanmay_summary,
                'ai_flags': ['PEDIATRIC_CONTEXT_REVIEW_REQUIRED'],
            },
        )
        if tanmay_report_created or not tanmay_report.file:
            tanmay_report.file.save(
                'Pediatric_Screening_Tanmay.pdf',
                ContentFile(tanmay_pdf),
                save=False,
            )
            tanmay_report.mime_type = 'application/pdf'
            tanmay_report.file_size_bytes = len(tanmay_pdf)
            tanmay_report.save(update_fields=['file', 'mime_type', 'file_size_bytes'])
        tanmay_report.extracted_text = (
            'Hemoglobin 11.2 g/dL. Serum Ferritin 14 ng/mL. Pediatric screening panel.'
        )
        tanmay_report.ai_summary = tanmay_summary
        tanmay_report.ai_flags = ['PEDIATRIC_CONTEXT_REVIEW_REQUIRED']
        tanmay_report.save(update_fields=['extracted_text', 'ai_summary', 'ai_flags'])

        AdvisedLabTest.objects.get_or_create(
            patient=aarav,
            doctor=patil,
            test_name='Vitamin D (25-OH)',
            defaults={'status': AdvisedLabTest.Status.PENDING},
        )
        AdvisedLabTest.objects.get_or_create(
            patient=tanmay,
            doctor=patil,
            test_name='CBC (Pediatric)',
            defaults={'status': AdvisedLabTest.Status.PENDING},
        )
        self.stdout.write('Synthetic reports and advised lab tests ready')

        now = timezone.now()
        hospital, hospital_created = HospitalOrganization.objects.update_or_create(
            slug='sahyadri-multi-specialty-hospital',
            defaults={
                'name': 'Sahyadri Multi-Specialty Hospital',
                'md_doctor': patil,
                'city': 'Pune',
                'address': 'Sahyadri Health Campus, Karve Road, Pune',
                'hospital_upi_id': 'sahyadri.hospital@okicici',
            },
        )
        membership, membership_created = (
            HospitalAssociateMembership.objects.update_or_create(
                hospital=hospital,
                doctor=kulkarni,
                defaults={
                    'department': 'Homeopathy',
                    'status': HospitalAssociateMembership.Status.ACTIVE,
                    'accepted_at': now,
                },
            )
        )
        self.stdout.write(
            f'Hospital {hospital.name} '
            f'{"created" if hospital_created else "updated"}; '
            f'associate {membership.doctor.full_name} '
            f'{"created" if membership_created else "updated"}'
        )

        aarav_slot, _ = _ensure_slot(
            aarav,
            patil,
            ConsultationSlot.BookingMode.SCHEDULED_AUDIO,
            {
                'slot_time': now.replace(minute=30, second=0, microsecond=0),
                'duration_mins': 15,
                'queue_status': ConsultationSlot.QueueStatus.WAITING,
                'has_uploaded_report': MedicalReport.objects.filter(
                    patient=aarav
                ).exists(),
                'payment_status': ConsultationSlot.PaymentStatus.PAID,
                'payment_mode': ConsultationSlot.PaymentMode.UPI,
                'fee_amount': 500,
                'utr_number': '458712903641',
                'payment_confirmed_at': now,
                'payment_confirmed_by': 'reception.patil@gravixhealth.demo',
                'amount_inr': '500.00',
            },
        )
        _ensure_slot(
            patients['meera'],
            patil,
            ConsultationSlot.BookingMode.CLINIC_QR_WALKIN,
            {
                'slot_time': now.replace(minute=0, second=0, microsecond=0),
                'duration_mins': 15,
                'queue_status': ConsultationSlot.QueueStatus.WAITING,
                'has_uploaded_report': MedicalReport.objects.filter(
                    patient=patients['meera']
                ).exists(),
                'payment_status': ConsultationSlot.PaymentStatus.PENDING,
                'payment_mode': ConsultationSlot.PaymentMode.CASH,
                'fee_amount': 500,
                'utr_number': None,
                'payment_confirmed_at': None,
                'payment_confirmed_by': '',
                'amount_inr': '500.00',
            },
        )
        escalated_reason = 'Synthetic demo: 48-hour escalated refund'
        escalated_slot = (
            ConsultationSlot.objects.filter(
                patient=patients['meera'],
                doctor=deshpande,
                refund_reason=escalated_reason,
            )
            .order_by('created_at')
            .first()
        )
        if escalated_slot is None:
            escalated_slot = ConsultationSlot(
                patient=patients['meera'],
                doctor=deshpande,
                booking_mode=ConsultationSlot.BookingMode.SCHEDULED_AUDIO,
            )
        escalated_slot.slot_time = now - timedelta(days=3)
        escalated_slot.duration_mins = 15
        escalated_slot.queue_status = ConsultationSlot.QueueStatus.COMPLETED
        escalated_slot.has_uploaded_report = False
        escalated_slot.payment_status = ConsultationSlot.PaymentStatus.PAID
        escalated_slot.payment_mode = ConsultationSlot.PaymentMode.UPI
        escalated_slot.fee_amount = 500
        escalated_slot.utr_number = '900000007712'
        escalated_slot.payment_confirmed_at = now - timedelta(days=3)
        escalated_slot.payment_confirmed_by = 'reception.deshpande@gravixhealth.demo'
        escalated_slot.amount_inr = '500.00'
        escalated_slot.refund_status = ConsultationSlot.RefundStatus.ESCALATED
        escalated_slot.refund_reason = escalated_reason
        escalated_slot.patient_refund_upi = 'meera.refunds@okhdfcbank'
        escalated_slot.refund_utr = None
        escalated_slot.refund_requested_at = now - timedelta(hours=52)
        escalated_slot.refund_settled_at = None
        escalated_slot.save()

        if not AuditLog.objects.filter(
            action_type='REFUND_ESCALATED',
            metadata_json__consultation_id=str(escalated_slot.id),
        ).exists():
            record_audit_log(
                'synthetic-seeder',
                'SYSTEM',
                'REFUND_ESCALATED',
                'ConsultationSlot',
                {
                    'consultation_id': str(escalated_slot.id),
                    'doctor_id': str(deshpande.id),
                    'patient_id': str(patients['meera'].id),
                    'refund_status': 'ESCALATED',
                    'elapsed_hours': 52,
                },
            )
        self.stdout.write(
            'Synthetic consultation slots and one escalated refund ready'
        )

        hospital_aarav_slot, _ = _ensure_slot(
            aarav,
            kulkarni,
            ConsultationSlot.BookingMode.CLINIC_QR_WALKIN,
            {
                'slot_time': now.replace(minute=10, second=0, microsecond=0),
                'duration_mins': 15,
                'queue_status': ConsultationSlot.QueueStatus.WAITING,
                'has_uploaded_report': MedicalReport.objects.filter(
                    patient=aarav
                ).exists(),
                'payment_status': ConsultationSlot.PaymentStatus.PAID,
                'payment_mode': ConsultationSlot.PaymentMode.UPI,
                'fee_amount': 500,
                'utr_number': '771234560001',
                'payment_confirmed_at': now,
                'payment_confirmed_by': 'hospital-md',
                'amount_inr': '500.00',
            },
            hospital=hospital,
        )
        _ensure_slot(
            patients['meera'],
            kulkarni,
            ConsultationSlot.BookingMode.SCHEDULED_AUDIO,
            {
                'slot_time': now.replace(minute=40, second=0, microsecond=0),
                'duration_mins': 15,
                'queue_status': ConsultationSlot.QueueStatus.WAITING,
                'has_uploaded_report': False,
                'payment_status': ConsultationSlot.PaymentStatus.PENDING,
                'payment_mode': ConsultationSlot.PaymentMode.CASH,
                'fee_amount': 300,
                'utr_number': None,
                'payment_confirmed_at': None,
                'payment_confirmed_by': '',
                'amount_inr': '300.00',
            },
            hospital=hospital,
        )
        sunita_slot, _ = _ensure_slot(
            sunita,
            deshpande,
            ConsultationSlot.BookingMode.SCHEDULED_AUDIO,
            {
                'slot_time': (now + timedelta(days=1)).replace(
                    hour=11, minute=0, second=0, microsecond=0
                ),
                'duration_mins': 15,
                'queue_status': ConsultationSlot.QueueStatus.WAITING,
                'has_uploaded_report': MedicalReport.objects.filter(patient=sunita).exists(),
                'payment_status': ConsultationSlot.PaymentStatus.PAID,
                'payment_mode': ConsultationSlot.PaymentMode.UPI,
                'fee_amount': 650,
                'utr_number': '771234560055',
                'payment_confirmed_at': now,
                'payment_confirmed_by': 'reception.deshpande@gravixhealth.demo',
                'amount_inr': '650.00',
            },
        )
        tanmay_slot, _ = _ensure_slot(
            tanmay,
            patil,
            ConsultationSlot.BookingMode.CLINIC_QR_WALKIN,
            {
                'slot_time': (now + timedelta(days=1)).replace(
                    hour=16, minute=15, second=0, microsecond=0
                ),
                'duration_mins': 15,
                'queue_status': ConsultationSlot.QueueStatus.WAITING,
                'has_uploaded_report': MedicalReport.objects.filter(patient=tanmay).exists(),
                'payment_status': ConsultationSlot.PaymentStatus.PENDING,
                'payment_mode': ConsultationSlot.PaymentMode.CASH,
                'fee_amount': 500,
                'utr_number': None,
                'payment_confirmed_at': None,
                'payment_confirmed_by': '',
                'amount_inr': '500.00',
            },
        )
        self.stdout.write(
            'Two hospital-only consultations and family-member slots for Sunita and Tanmay ready'
        )

        if not DigitalPrescription.objects.filter(
            rx_code='GRX-RX-2026-0142'
        ).exists():
            rx = DigitalPrescription(
                rx_code='GRX-RX-2026-0142',
                consultation=aarav_slot,
                patient=aarav,
                doctor=patil,
                medical_system=DigitalPrescription.MedicalSystem.ORTHO,
                symptoms=['Knee pain', 'Morning stiffness'],
                medicines=[
                    {
                        'medicine': 'Paracetamol 500 mg',
                        'dosage': '1-0-1',
                        'timing': 'After food',
                        'days': 5,
                    },
                    {
                        'medicine': 'Vitamin D3 60K',
                        'dosage': 'Once weekly',
                        'timing': 'After breakfast',
                        'days': 28,
                    },
                ],
                advised_tests=['Vitamin D (25-OH)'],
                clinical_notes=(
                    'Synthetic orthopaedic demo prescription. '
                    'Not a real medical record.'
                ),
                issued_at=now,
            )
            rx.hmac_signature = compute_rx_hmac(rx)
            rx.save()
            self.stdout.write(
                'Locked synthetic prescription GRX-RX-2026-0142 ready'
            )

        if not DigitalPrescription.objects.filter(
            rx_code='GRX-RX-2026-HOSP-01'
        ).exists():
            hospital_rx = DigitalPrescription(
                rx_code='GRX-RX-2026-HOSP-01',
                consultation=hospital_aarav_slot,
                patient=aarav,
                doctor=kulkarni,
                medical_system=DigitalPrescription.MedicalSystem.HOMEOPATHY,
                symptoms=['Knee pain', 'Morning stiffness'],
                medicines=[
                    {
                        'medicine': 'Arnica Montana 30C',
                        'dosage': '5 drops',
                        'timing': 'Morning',
                        'days': 7,
                    },
                    {
                        'medicine': 'Rhus Tox 30C',
                        'dosage': '5 drops',
                        'timing': 'Night',
                        'days': 7,
                    },
                ],
                advised_tests=[],
                clinical_notes=(
                    'Synthetic hospital OPD demo prescription. '
                    'Not a real medical record.'
                ),
                issued_at=now,
            )
            hospital_rx.hmac_signature = compute_rx_hmac(hospital_rx)
            hospital_rx.save()
            self.stdout.write(
                'Locked hospital prescription GRX-RX-2026-HOSP-01 ready'
            )

        if not DigitalPrescription.objects.filter(
            rx_code='GRX-RX-2026-SUNITA-01'
        ).exists():
            sunita_rx = DigitalPrescription(
                rx_code='GRX-RX-2026-SUNITA-01',
                consultation=sunita_slot,
                patient=sunita,
                doctor=deshpande,
                medical_system=DigitalPrescription.MedicalSystem.ALLOPATHY,
                symptoms=['Fatigue', 'Thyroid follow-up'],
                medicines=[
                    {
                        'medicine': 'Thyronorm 50 mcg',
                        'dosage': '1-0-0',
                        'timing': 'Before breakfast',
                        'days': 30,
                    },
                ],
                advised_tests=['TSH follow-up'],
                clinical_notes=(
                    'Synthetic endocrinology demo prescription for family member. '
                    'Not a real medical record.'
                ),
                issued_at=now,
            )
            sunita_rx.hmac_signature = compute_rx_hmac(sunita_rx)
            sunita_rx.save()
            self.stdout.write('Locked synthetic prescription GRX-RX-2026-SUNITA-01 ready')

        if not DigitalPrescription.objects.filter(
            rx_code='GRX-RX-2026-TANMAY-01'
        ).exists():
            tanmay_rx = DigitalPrescription(
                rx_code='GRX-RX-2026-TANMAY-01',
                consultation=tanmay_slot,
                patient=tanmay,
                doctor=patil,
                medical_system=DigitalPrescription.MedicalSystem.ALLOPATHY,
                symptoms=['Mild fever', 'Cough'],
                medicines=[
                    {
                        'medicine': 'Paracetamol Syrup',
                        'dosage': '5 ml',
                        'timing': 'After food',
                        'days': 3,
                    },
                ],
                advised_tests=['CBC (Pediatric)'],
                clinical_notes=(
                    'Synthetic pediatric demo prescription for family member. '
                    'Not a real medical record.'
                ),
                issued_at=now,
            )
            tanmay_rx.hmac_signature = compute_rx_hmac(tanmay_rx)
            tanmay_rx.save()
            self.stdout.write('Locked synthetic prescription GRX-RX-2026-TANMAY-01 ready')

        if not AuditLog.objects.filter(action_type='SYNTHETIC_DEMO_SEEDED').exists():
            record_audit_log(
                'synthetic-seeder',
                'SYSTEM',
                'SYNTHETIC_DEMO_SEEDED',
                'DemoDataset',
                {
                    'doctors': len(DOCTORS),
                    'patients': len(PATIENTS) + 2,
                    'clinics': len(CLINICS),
                    'receptionists': len(RECEPTIONISTS),
                    'grievances': 2,
                    'reports': 3,
                    'advised_tests': 2,
                    'consultation_slots': 7,
                    'hospital_consultations': 2,
                    'hospitals': 1,
                    'hospital_associates': 1,
                    'escalated_refunds': 1,
                    'prescriptions': 4,
                    'emergency_tokens': 3,
                    'family_dependents': 2,
                },
            )
            record_audit_log(
                aarav.email,
                'PATIENT',
                'CONSENT_GRANTED',
                'ConsentGrant',
                {
                    'patient_id': str(aarav.id),
                    'doctor_id': str(patil.id),
                },
            )
            record_audit_log(
                'admin@gravixhealth.demo',
                'SUPER_ADMIN',
                'DOCTOR_CREDENTIAL_REVIEWED',
                'DoctorProfile',
                {
                    'doctor_id': str(patil.id),
                    'verification_status': patil.verification_status,
                },
            )
            self.stdout.write('Initial metadata-only audit logs created')

        _seed_role_notifications(aarav, patil)
        self.stdout.write('Role-scoped structured notifications ready')

        self.stdout.write(self.style.SUCCESS('Synthetic demo data is ready.'))
