Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  GRAVIX HEALTH - Local Launch Script" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd 'D:\my project\backend'; python manage.py migrate --noinput; python manage.py runserver 127.0.0.1:8000"
Start-Sleep -Seconds 2
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd 'D:\my project\frontend'; npm run dev"

Write-Host "Backend: http://127.0.0.1:8000 | Frontend: http://localhost:5173" -ForegroundColor Green
