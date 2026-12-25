import io

from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from patients.models import PatientProfile
from super_admin.models import AuditLog


@override_settings(DEBUG=True)
class FamilyProfileTests(TestCase):
    """Family member profiles, guardian switch, and anti-IDOR access control."""

    def setUp(self):
        call_command('seed_synthetic_data', stdout=io.StringIO())
        cache.clear()
        self.client = APIClient()
        self.client.credentials(
            HTTP_X_DEMO_ROLE='PATIENT',
            HTTP_X_DEMO_USER_EMAIL='aarav.kulkarni@demo.gravix',
        )
        self.aarav = PatientProfile.objects.get(email='aarav.kulkarni@gravixhealth.demo')
        self.sunita = PatientProfile.objects.get(email='sunita.kulkarni@gravixhealth.demo')
        self.tanmay = PatientProfile.objects.get(email='tanmay.kulkarni@gravixhealth.demo')
        self.meera = PatientProfile.objects.get(email='meera.joshi@gravixhealth.demo')

    def test_guardian_can_switch_to_dependent_via_patient_id(self):
        response = self.client.get(f'/api/patients/me/', {'patient_id': str(self.sunita.id)})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['id'], str(self.sunita.id))
        self.assertEqual(response.data['full_name'], 'Sunita Kulkarni')
        self.assertEqual(response.data['relationship_label'], 'MOTHER')
        self.assertEqual(str(response.data['guardian']), str(self.aarav.id))

    def test_guardian_can_still_switch_to_self(self):
        response = self.client.get(f'/api/patients/me/', {'patient_id': str(self.aarav.id)})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['id'], str(self.aarav.id))

    def test_unrelated_patient_returns_403_forbidden(self):
        response = self.client.get(f'/api/patients/me/', {'patient_id': str(self.meera.id)})
        self.assertEqual(response.status_code, 403)

    def test_family_list_returns_guardian_primary_and_dependents(self):
        response = self.client.get('/api/patients/family/')
        self.assertEqual(response.status_code, 200)
        self.assertIn('primary', response.data)
        self.assertIn('dependents', response.data)
        self.assertEqual(str(response.data['primary']['id']), str(self.aarav.id))
        self.assertEqual(len(response.data['dependents']), 2)
        dependents = {item['full_name']: item for item in response.data['dependents']}
        self.assertEqual(dependents['Sunita Kulkarni']['relationship_label'], 'MOTHER')
        self.assertEqual(dependents['Sunita Kulkarni']['blood_group'], 'A+')
        self.assertEqual(
            dependents['Sunita Kulkarni']['emergency_token'],
            'GRX-EMG-SUNITA-2026',
        )
        self.assertEqual(dependents['Tanmay Kulkarni']['relationship_label'], 'CHILD')
        self.assertEqual(dependents['Tanmay Kulkarni']['blood_group'], 'B+')
        self.assertEqual(
            dependents['Tanmay Kulkarni']['emergency_token'],
            'GRX-EMG-TANMAY-2026',
        )

    def test_family_add_creates_dependent_for_guardian(self):
        response = self.client.post(
            '/api/patients/family/add/',
            {
                'full_name': 'Ritu Kulkarni',
                'relationship_label': 'CHILD',
                'blood_group': 'B+',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(str(response.data['guardian']), str(self.aarav.id))
        self.assertEqual(response.data['relationship_label'], 'CHILD')
        self.assertTrue(
            PatientProfile.objects.filter(
                guardian=self.aarav,
                relationship_label='CHILD',
                full_name='Ritu Kulkarni',
            ).exists()
        )

    def test_family_add_blocks_sixth_dependent(self):
        for index in range(3):
            response = self.client.post(
                '/api/patients/family/add/',
                {
                    'full_name': f'Dev Kulkarni {index}',
                    'relationship_label': 'CHILD',
                    'blood_group': 'O+',
                },
                format='json',
            )
            self.assertEqual(response.status_code, 201)

        response = self.client.post(
            '/api/patients/family/add/',
            {
                'full_name': 'Sixth Kulkarni',
                'relationship_label': 'CHILD',
                'blood_group': 'O+',
            },
            format='json',
        )
        self.assertEqual(response.status_code, 400)

    def test_family_delete_removes_dependent_and_audits(self):
        created = self.client.post(
            '/api/patients/family/add/',
            {
                'full_name': 'Temp Kulkarni',
                'relationship_label': 'CHILD',
                'blood_group': 'O+',
            },
            format='json',
        )
        self.assertEqual(created.status_code, 201)
        dependent_id = created.data['id']
        response = self.client.delete(f'/api/patients/family/{dependent_id}/delete/')
        self.assertEqual(response.status_code, 200)
        self.assertFalse(
            PatientProfile.objects.filter(pk=dependent_id).exists()
        )
        self.assertTrue(
            AuditLog.objects.filter(
                action_type='FAMILY_MEMBER_DELETED',
                target_resource_type='PatientProfile',
            ).exists()
        )

    def test_family_delete_blocks_dependent_with_clinical_records(self):
        response = self.client.delete(f'/api/patients/family/{self.sunita.id}/delete/')
        self.assertEqual(response.status_code, 400)
        self.assertTrue(PatientProfile.objects.filter(pk=self.sunita.pk).exists())

    def test_family_delete_blocks_primary_profile(self):
        response = self.client.delete(
            f'/api/patients/family/{self.aarav.id}/delete/'
        )
        self.assertEqual(response.status_code, 400)
        self.assertTrue(
            PatientProfile.objects.filter(pk=self.aarav.pk).exists()
        )

    def test_family_delete_blocks_another_users_dependent(self):
        other_dependent = PatientProfile.objects.create(
            full_name='Meera Dependent',
            email='meera.dependent@gravixhealth.demo',
            guardian=self.meera,
            relationship_label='CHILD',
        )
        response = self.client.delete(
            f'/api/patients/family/{other_dependent.id}/delete/'
        )
        self.assertEqual(response.status_code, 403)
        self.assertTrue(
            PatientProfile.objects.filter(pk=other_dependent.pk).exists()
        )
