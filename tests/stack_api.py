import http.cookiejar
import json
import os
import subprocess
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener
from uuid import uuid4

BASE = os.environ["RX_TEST_URL"]
ADMIN = {"login": os.environ["RX_TEST_ADMIN"], "password": os.environ["RX_TEST_PASSWORD"]}
TEACHER_PASSWORD = "test-only-teacher-password"


class Client:
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.opener = build_opener(HTTPCookieProcessor(self.jar))

    def request(self, path, method="GET", body=None, headers=None):
        headers = {"Origin": BASE, **(headers or {})}
        if body is not None:
            body = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        try:
            response = self.opener.open(Request(BASE + path, data=body, method=method, headers=headers), timeout=10)
        except HTTPError as error:
            response = error
        with response:
            data = response.read()
            if data and response.headers.get_content_type() == "application/json":
                data = json.loads(data)
            return response.status, data, response.headers


class StackTest(unittest.TestCase):
    def check(self, client, path, expected=200, **options):
        status, body, headers = client.request(path, **options)
        self.assertEqual(status, expected, f"{options.get('method', 'GET')} {path}")
        return body, headers

    def admin(self):
        client = Client()
        self.check(client, "/api/v1/auth/login", method="POST", body=ADMIN)
        return client

    def license(self, admin, **fields):
        payload = {
            "company": "Test Academy",
            "teacher_email": f"qa-{uuid4().hex}@example.com",
            "seats": 25,
            "expires_on": None,
            **fields,
        }
        row, _ = self.check(admin, "/api/v1/licenses", 201, method="POST", body=payload)
        return payload, row

    def issue_link(self, admin, license_id):
        data, _ = self.check(admin, f"/api/v1/licenses/{license_id}/teacher-setup", 201, method="POST")
        return data["path"].removeprefix("/teacher/#setup/")

    def sql(self, statement):
        # The project and environment file identify the disposable stack created by run-stack.sh.
        project = os.environ["RX_TEST_PROJECT"]
        self.assertTrue(project.startswith("robocode-xr-tests-"))
        subprocess.run(
            ["docker", "compose", "--env-file", os.environ["RX_TEST_ENV"], "-p", project,
             "exec", "-T", "db", "psql", "-v", "ON_ERROR_STOP=1", "-q",
             "-U", "robocode_test", "-d", "robocode_test"],
            input=statement, text=True, check=True,
        )


class ContractTests(StackTest):
    def test_swagger_and_openapi_contract(self):
        client = Client()
        docs, _ = self.check(client, "/docs")
        self.assertIn(b"SwaggerUIBundle", docs)
        schema, _ = self.check(client, "/openapi.json")
        paths = schema["paths"]
        for path, method, code, security in [
            ("/auth/login", "post", "200", None),
            ("/auth/me", "get", "200", "AdminSession"),
            ("/licenses", "post", "201", "AdminSession"),
            ("/licenses/{license_id}/archive", "post", "200", "AdminSession"),
            ("/licenses/{license_id}/teacher-setup", "post", "201", "AdminSession"),
            ("/teacher/auth/password", "post", "204", None),
            ("/teacher/auth/me", "get", "200", "TeacherSession"),
            ("/dashboard", "get", "200", "AdminSession"),
        ]:
            with self.subTest(path=path, method=method):
                operation = paths["/api/v1" + path][method]
                self.assertIn(code, operation["responses"])
                self.assertEqual(operation.get("security"), [{security: []}] if security else None)

        components = schema["components"]
        self.assertEqual(components["securitySchemes"]["AdminSession"]["name"], "rx_admin_session")
        self.assertEqual(components["securitySchemes"]["TeacherSession"]["name"], "rx_teacher_session")
        license_input = components["schemas"]["LicenseInput"]
        self.assertEqual(set(license_input["required"]), {"company", "teacher_email", "seats"})
        self.assertEqual([item["required"] for item in license_input["oneOf"]], [["expires_on"], ["duration"]])
        seats = license_input["properties"]["seats"]
        self.assertEqual((seats["type"], seats["minimum"], seats["maximum"]), ("integer", 1, 100))
        self.assertEqual(set(components["schemas"]["TeacherAccess"]["required"]), {"id", "email", "license"})
        self.assertNotIn("password", components["schemas"]["Admin"]["properties"])


class IntegrationTests(StackTest):
    def test_license_lifecycle_and_audit(self):
        admin = self.admin()
        payload, row = self.license(admin)
        path = f"/api/v1/licenses/{row['id']}"
        self.check(admin, "/api/v1/licenses", 409, method="POST", body=payload)
        self.check(admin, path, method="PUT", body={**payload, "seats": 71})
        persisted, _ = self.check(self.admin(), path)
        self.assertEqual(persisted["seats"], 71)
        archived, _ = self.check(admin, path + "/archive", method="POST")
        self.assertEqual(archived["status"], "revoked")
        repeated, _ = self.check(admin, path + "/archive", method="POST")
        self.assertEqual(repeated, archived)
        history, _ = self.check(admin, path + "/history")
        self.assertEqual([(event["action"], event["seats"]) for event in history],
                         [("created", 25), ("updated", 71), ("revoked", 71)])
        self.assertTrue(all(event["actor_login"] == ADMIN["login"] for event in history))
        self.assertNotEqual(self.license(admin, **payload)[1]["id"], row["id"])

    def test_expiry_and_daily_chart_from_postgres(self):
        admin = self.admin()
        before, _ = self.check(admin, "/api/v1/dashboard?days=4")
        today = date.fromisoformat(before["today"])
        payload, row = self.license(admin, expires_on=today.isoformat(), seats=14)
        self.assertEqual(row["status"], "active")
        row_id = row["id"]
        self.sql(f"""
            UPDATE licenses SET expires_on = DATE '{today}' - 1 WHERE id = {row_id};
            UPDATE license_events
              SET occurred_at = timezone('Europe/Kyiv', (DATE '{today}' - 3) + TIME '12:00'),
                  expires_on = DATE '{today}' - 1, seats = 9 WHERE license_id = {row_id};
            INSERT INTO license_events (license_id, action, actor_login, occurred_at, company, teacher_email, seats, expires_on)
              SELECT id, 'updated', 'qa-admin', timezone('Europe/Kyiv', (DATE '{today}' - 2) + TIME '12:00'),
                company, teacher_email, seats, expires_on FROM licenses WHERE id = {row_id};
        """)
        expired, _ = self.check(admin, f"/api/v1/licenses/{row_id}")
        self.assertEqual(expired["status"], "expired")
        self.assertIsNotNone(expired["archived_at"])
        after, _ = self.check(admin, "/api/v1/dashboard?days=4")
        self.assertEqual([point["date"] for point in after["trend"]],
                         [(today - timedelta(days=offset)).isoformat() for offset in (3, 2, 1, 0)])
        self.assertEqual([b["seats"] - a["seats"] for a, b in zip(before["trend"], after["trend"])], [9, 14, 14, 0])
        self.license(admin, **payload)

    def test_concurrent_duplicate_license(self):
        payload = {"company": "Concurrent Test", "teacher_email": f"qa-{uuid4().hex}@example.com",
                   "seats": 8, "expires_on": None}
        with ThreadPoolExecutor(max_workers=2) as executor:
            clients = [self.admin(), self.admin()]
            statuses = executor.map(
                lambda client: client.request("/api/v1/licenses", method="POST", body=payload)[0],
                clients,
            )
            self.assertEqual(sorted(statuses), [201, 409])


class SecurityTests(StackTest):
    def test_origin_and_admin_session_lifecycle(self):
        client = Client()
        self.check(client, "/api/v1/licenses", 401)
        self.check(client, "/api/v1/auth/login", 403, method="POST", body=ADMIN,
                   headers={"Origin": "https://outside.example"})
        self.check(client, "/api/v1/auth/login", 401, method="POST", body={**ADMIN, "password": "wrong"})
        result, headers = self.check(client, "/api/v1/auth/login", method="POST", body={**ADMIN, "remember": True})
        self.assertEqual(result, {"login": ADMIN["login"]})
        self.assertEqual(headers["Cache-Control"], "no-store")
        for attribute in ("httponly", "samesite=lax", "max-age=2592000"):
            self.assertIn(attribute, headers["Set-Cookie"].lower())
        token = next(cookie.value for cookie in client.jar if cookie.name == "rx_admin_session")
        self.check(client, "/api/v1/auth/logout", 204, method="POST")
        self.check(Client(), "/api/v1/auth/me", 401, headers={"Cookie": f"rx_admin_session={token}"})

    def test_teacher_class_settings_persist_and_are_private(self):
        admin = self.admin()
        teachers = [Client(), Client()]
        for teacher in teachers:
            payload, row = self.license(admin)
            token = self.issue_link(admin, row['id'])
            self.check(teacher, '/api/v1/teacher/auth/password', 204, method='POST',
                       body={'token': token, 'password': TEACHER_PASSWORD})
            self.check(teacher, '/api/v1/teacher/auth/login', method='POST',
                       body={'email': payload['teacher_email'], 'password': TEACHER_PASSWORD})

        base = '/api/v1/teacher/class-settings'
        class_id = str(uuid4())
        path = f'{base}/{class_id}'
        data = {'usage': ['embedded', 'other'], 'custom_usage': 'Астрономія',
                'age_categories': ['under_8', '8_9', '10_11', '12_13', '14_15', '16_plus']}
        self.check(Client(), path, 401)
        self.check(teachers[0], path, 422, method='PUT', body={**data, 'custom_usage': ' '})
        self.check(teachers[0], path, 422, method='PUT', body={**data, 'age_categories': ['all']})
        self.check(teachers[0], path, 403, method='PUT', body=data, headers={'Origin': 'https://example.com'})
        self.check(teachers[0], path, method='PUT', body={**data, 'custom_usage': ' Астрономія '})
        stored, _ = self.check(teachers[0], path)
        self.assertEqual(stored, {'class_id': class_id, **data})
        listing, _ = self.check(teachers[0], base)
        self.assertEqual(listing, [stored])
        self.check(teachers[1], path, 404)
        empty, _ = self.check(teachers[1], base)
        self.assertEqual(empty, [])
        self.check(teachers[1], path, 204, method='DELETE')
        self.check(teachers[0], path)
        self.check(teachers[0], path, 204, method='DELETE')
        self.check(teachers[0], path, 404)

    def test_teacher_role_password_links_and_revocation(self):
        admin, teacher = self.admin(), Client()
        payload, row = self.license(admin)
        path = f"/api/v1/licenses/{row['id']}"
        auth = "/api/v1/teacher/auth"
        self.check(admin, auth + "/me", 401)
        self.check(teacher, path + "/teacher-setup", 401, method="POST")
        first = self.issue_link(admin, row["id"])
        second = self.issue_link(admin, row["id"])
        for token, expected in ((first, 400), (second, 204), (second, 400)):
            self.check(teacher, auth + "/password", expected, method="POST",
                       body={"token": token, "password": TEACHER_PASSWORD})
        credentials = {"email": payload["teacher_email"].upper(), "password": TEACHER_PASSWORD}
        account, headers = self.check(teacher, auth + "/login", method="POST", body=credentials)
        self.assertEqual(account["license"]["seats"], payload["seats"])
        self.assertIn("path=/api/v1/teacher", headers["Set-Cookie"].lower())
        self.assertNotIn("max-age", headers["Set-Cookie"].lower())
        self.check(teacher, "/api/v1/licenses", 401)
        pending = self.issue_link(admin, row["id"])
        self.check(admin, path + "/archive", method="POST")
        self.check(teacher, auth + "/me", 401)
        self.check(teacher, auth + "/login", 403, method="POST", body=credentials)
        self.check(teacher, auth + "/password", 400, method="POST",
                   body={"token": pending, "password": TEACHER_PASSWORD})

    def test_validation_response_omits_submitted_password(self):
        oversized = "PRIVATE_PASSWORD_SAMPLE" * 50
        body, _ = self.check(Client(), "/api/v1/auth/login", 422, method="POST",
                             body={**ADMIN, "password": oversized})
        self.assertNotIn("PRIVATE_PASSWORD_SAMPLE", json.dumps(body))

    def test_password_reset_revokes_sessions_and_expired_link_is_rejected(self):
        admin, teacher = self.admin(), Client()
        payload, row = self.license(admin)
        auth = "/api/v1/teacher/auth"
        password_path = auth + "/password"
        token = self.issue_link(admin, row["id"])
        self.check(teacher, password_path, 204, method="POST", body={"token": token, "password": TEACHER_PASSWORD})
        login = {"email": payload["teacher_email"], "password": TEACHER_PASSWORD}
        self.check(teacher, auth + "/login", method="POST", body=login)

        expired_token = self.issue_link(admin, row["id"])
        self.sql(f"UPDATE teacher_password_links SET expires_at = now() - interval '1 second' WHERE license_id = {row['id']};")
        self.check(Client(), password_path, 400, method="POST",
                   body={"token": expired_token, "password": TEACHER_PASSWORD})
        new_password = "test-only-password-after-reset"
        self.check(Client(), password_path, 204, method="POST",
                   body={"token": self.issue_link(admin, row["id"]), "password": new_password})
        self.check(teacher, auth + "/me", 401)
        self.check(teacher, auth + "/login", 401, method="POST", body=login)
        self.check(teacher, auth + "/login", method="POST", body={**login, "password": new_password})

    def test_login_rate_limit(self):
        self.admin()  # Start with a fresh attempt window.
        client = Client()
        wrong = {**ADMIN, "password": "wrong"}
        try:
            for _ in range(10):
                self.check(client, "/api/v1/auth/login", 401, method="POST", body=wrong)
            self.check(client, "/api/v1/auth/login", 429, method="POST", body=ADMIN)
        finally:
            self.sql("DELETE FROM admin_login_attempts;")
