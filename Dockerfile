FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY backend/requirements.txt /tmp/robocode-requirements.txt
RUN pip install --no-cache-dir -r /tmp/robocode-requirements.txt
COPY backend /app/backend
COPY admin-prototype/index.html /app/admin-prototype/index.html
COPY admin-prototype/src /app/admin-prototype/src
COPY teacher-portal/dist /app/teacher-portal/dist

USER 10001:10001
EXPOSE 8000
CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000"]
