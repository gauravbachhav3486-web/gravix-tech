import io

from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from consultations.models import ConsultationSlot, DigitalPrescription
from doctors.models import (
    DoctorProfile,
    HospitalAssociateMembership,
    HospitalOrganization,
)
from patients.models import PatientProfile


def _client(role, email):
    client = APIClient()
    client.credentials(
        HTTP_X_DEMO_ROLE=role,
        HTTP_X_DEMO_USER_EMAIL=email,
    )
    return client


@override_settings(DEBUG=True)
class HospitalOversightTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('seed_synthetic_data', stdout=io.StringIO())
        cls.patil = DoctorProfile.objects.get(
            email='dr.patil@gravixhealth.demo'
        )
        cls.kulkarni = DoctorProfile.objects.get(
            email='dr.kulkarni@gravixhealth.demo'
        )
        cls.deshpande = DoctorProfile.objects.get(
            email='dr.kavita.deshpande@gravixhealth.demo'
        )
        cls.deshukh = DoctorProfile.objects.get(
            email='dr.deshmukh@gravixhealth.demo'
        )
        cls.aarav = PatientProfile.objects.get(
            email='aarav.kulkarni@gravixhealth.demo'
        )
        cls.hospital = HospitalOrganization.objects.get(
            slug='sahyadri-multi-specialty-hospital'
        )
        cls.hospital_slots = ConsultationSlot.objects.filter(
            hospital=cls.hospital
        )

    def test_seeded_hospital_and_active_associate(self):
        self.assertEqual(self.hospital.md_doctor_id, self.patil.id)
        membership = HospitalAssociateMembership.objects.get(
            hospital=self.hospital,
            doctor=self.kulkarni,
        )
        self.assertEqual(
            membership.status,
            HospitalAssociateMembership.Status.ACTIVE,
        )
        self.assertEqual(self.hospital_slots.count(), 2)
        self.assertTrue(
            DigitalPrescription.objects.filter(
                consultation__hospital=self.hospital,
                rx_code='GRX-RX-2026-HOSP-01',
            ).exists()
        )

        md_directory = _client('DOCTOR', self.patil.email).get(
            '/api/doctors/hospitals/'
        )
        self.assertEqual(md_directory.status_code, 200)
        self.assertEqual(
            [item['id'] for item in md_directory.data['led_hospitals']],
            [str(self.hospital.id)],
        )
        self.assertEqual(
            md_directory.data['led_hospitals'][0]['associates'][0]['status'],
            'ACTIVE',
        )
        associate_directory = _client('DOCTOR', self.kulkarni.email).get(
            '/api/doctors/hospitals/'
        )
        self.assertEqual(associate_directory.status_code, 200)
        self.assertEqual(
            associate_directory.data['memberships'][0]['hospital_id'],
            str(self.hospital.id),
        )

    def test_public_hospital_directory_lists_only_active_associates(self):
        HospitalAssociateMembership.objects.create(
            hospital=self.hospital,
            doctor=self.deshpande,
            department='Reproductive Medicine',
            status=HospitalAssociateMembership.Status.INVITED,
        )
        response = APIClient().get(
            '/api/doctors/hospitals/public/'
            'sahyadri-multi-specialty-hospital/'
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data['name'],
            'Sahyadri Multi-Specialty Hospital',
        )
        self.assertEqual(
            response.data['md_doctor']['id'],
            str(self.patil.id),
        )
        self.assertEqual(
            [item['doctor_id'] for item in response.data['associates']],
            [str(self.kulkarni.id)],
        )
        self.assertIn('Homeopathy', response.data['specialties'])
        associate = response.data['associates'][0]
        self.assertEqual(associate['doctor_name'], self.kulkarni.full_name)
        self.assertEqual(associate['department'], 'Homeopathy')
        self.assertEqual(associate['status'], 'ACTIVE')
        self.assertIn('live_queue', associate)
        self.assertIn('next_token', associate['live_queue'])
        self.assertIn('next_token', response.data['live_queue'])
        self.assertEqual(
            APIClient().get(
                '/api/doctors/hospitals/public/does-not-exist/'
            ).status_code,
            404,
        )

    def test_create_hospital_and_invite_accept_flow(self):
        patil = _client('DOCTOR', self.patil.email)
        created = patil.post(
            '/api/doctors/hospitals/',
            {
                'name': 'Deccan Care Hospital',
                'city': 'Pune',
                'address': 'Deccan Gymkhana, Pune',
                'hospital_upi_id': 'deccancare@okicici',
            },
            format='json',
        )
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.data['md_doctor_id'], str(self.patil.id))
        hospital_id = created.data['id']

        forbidden = _client('DOCTOR', self.kulkarni.email).post(
            f'/api/doctors/hospitals/{hospital_id}/invite/',
            {'council_reg_no': self.deshpande.council_reg_no},
            format='json',
        )
        self.assertEqual(forbidden.status_code, 403)

        invited = patil.post(
            f'/api/doctors/hospitals/{hospital_id}/invite/',
            {
                'council_reg_no': self.deshpande.council_reg_no,
                'department': 'Reproductive Medicine',
            },
            format='json',
        )
        self.assertEqual(invited.status_code, 201)
        self.assertEqual(invited.data['status'], 'INVITED')

        accepted = _client('DOCTOR', self.deshpande.email).post(
            f'/api/doctors/hospitals/{hospital_id}/accept/',
            {},
            format='json',
        )
        self.assertEqual(accepted.status_code, 200)
        self.assertEqual(accepted.data['status'], 'ACTIVE')
        self.assertIsNotNone(accepted.data['accepted_at'])

        oversight = patil.get(
            f'/api/doctors/hospitals/{hospital_id}/md-oversight/'
        )
        self.assertEqual(oversight.status_code, 200)
        self.assertEqual(
            oversight.data['selected_doctor_id'],
            None,
        )
        associate_ids = {
            item['doctor_id'] for item in oversight.data['associates']
        }
        self.assertIn(str(self.deshpande.id), associate_ids)

    def test_unapproved_doctor_cannot_be_invited(self):
        patil = _client('DOCTOR', self.patil.email)
        response = patil.post(
            f'/api/doctors/hospitals/{self.hospital.id}/invite/',
            {'council_reg_no': self.deshukh.council_reg_no},
            format='json',
        )
        self.assertEqual(response.status_code, 404)

    def test_only_md_can_read_oversight_and_private_visits_are_isolated(self):
        forbidden = _client('DOCTOR', self.kulkarni.email).get(
            f'/api/doctors/hospitals/{self.hospital.id}/md-oversight/'
        )
        self.assertEqual(forbidden.status_code, 403)

        oversight = _client('DOCTOR', self.patil.email).get(
            f'/api/doctors/hospitals/{self.hospital.id}/md-oversight/'
        )
        self.assertEqual(oversight.status_code, 200)
        consultation_ids = {
            item['id'] for item in oversight.data['consultations']
        }
        self.assertEqual(
            consultation_ids,
            {str(slot.id) for slot in self.hospital_slots},
        )
        private_slot = ConsultationSlot.objects.filter(
            patient=self.aarav,
            doctor=self.patil,
            hospital__isnull=True,
        ).first()
        self.assertIsNotNone(private_slot)
        self.assertNotIn(str(private_slot.id), consultation_ids)

        kulkarni_revenue = next(
            item
            for item in oversight.data['revenue']
            if item['doctor_id'] == str(self.kulkarni.id)
        )
        self.assertEqual(kulkarni_revenue['daily']['upi_collected'], 500)
        self.assertEqual(kulkarni_revenue['daily']['pending'], 300)
        self.assertEqual(kulkarni_revenue['daily']['total_collected'], 500)

        filtered = _client('DOCTOR', self.patil.email).get(
            f'/api/doctors/hospitals/{self.hospital.id}/md-oversight/'
            f'?doctor_id={self.kulkarni.id}'
        )
        self.assertEqual(filtered.status_code, 200)
        self.assertEqual(
            {item['doctor_id'] for item in filtered.data['consultations']},
            {str(self.kulkarni.id)},
        )
        self.assertTrue(
            all(
                item['doctor_id'] == str(self.kulkarni.id)
                for item in filtered.data['prescriptions']
            )
        )
