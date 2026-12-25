from django.contrib import admin

from .models import AdvisedLabTest, MedicalReport


@admin.register(MedicalReport)
class MedicalReportAdmin(admin.ModelAdmin):
    list_display = (
        'title',
        'patient',
        'report_type',
        'is_doctor_reviewed',
        'regeneration_count',
        'created_at',
    )
    list_filter = ('report_type', 'is_doctor_reviewed')
    search_fields = ('title', 'patient__full_name', 'patient__email')
    readonly_fields = ('created_at', 'file_size_bytes', 'mime_type')


@admin.register(AdvisedLabTest)
class AdvisedLabTestAdmin(admin.ModelAdmin):
    list_display = ('test_name', 'patient', 'doctor', 'status', 'created_at')
    list_filter = ('status',)
    search_fields = ('test_name', 'patient__full_name', 'doctor__full_name')
