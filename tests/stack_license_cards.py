from concurrent.futures import ThreadPoolExecutor
from uuid import UUID, uuid4
from urllib.parse import quote

from stack_api import Client, StackTest, TEACHER_PASSWORD


class LicenseCardTests(StackTest):
    def payload(self):
        return {
            "company": "Academy", "leader_name": "Керівник",
            "leader_email": f"leader-{uuid4().hex}@example.com", "leader_phone": None,
            "countries": ["UA", "DE"], "recipient_name": "Викладач",
            "recipient_email": f"recipient-{uuid4().hex}@example.com",
            "seats": 30, "expires_on": None,
        }

    def test_create_emails_login_and_history(self):
        admin, teacher = self.admin(), Client()
        payload = self.payload()
        card, _ = self.check(admin, "/api/v1/license-cards", 201, method="POST", body=payload)
        UUID(card["uuid"])
        self.assertEqual(card["teacher_email"], payload["recipient_email"])
        url = "/api/v1/license-cards/" + card["uuid"]
        self.assertEqual(self.check(admin, url)[0]["countries"], ["UA", "DE"])
        mail = self.check(admin, url + "/messages")[0]
        self.assertEqual({message["kind"] for message in mail}, {"password_setup", "license_assigned"})
        token = next(message["body"].split("#setup/")[1] for message in mail if message["kind"] == "password_setup")
        activity = self.check(admin, url + "/activity")[0]
        self.assertNotIn(token, str(activity))
        self.check(teacher, "/api/v1/teacher/auth/password", 204, method="POST",
                   body={"token": token, "password": TEACHER_PASSWORD})
        access, _ = self.check(teacher, "/api/v1/teacher/auth/login", method="POST",
                               body={"email": payload["recipient_email"], "password": TEACHER_PASSWORD})
        self.assertTrue(access["first_login"])
        self.assertEqual(access["profile_name"], payload["recipient_name"])
        first_class, _ = self.check(teacher, "/api/v1/teacher/classes", 201, method="POST",
                                    body={"name": "7-А", "seats": 25})
        self.check(teacher, "/api/v1/teacher/classes", 409, method="POST",
                   body={"name": "7-Б", "seats": 6})
        summary, _ = self.check(teacher, "/api/v1/teacher/classes")
        self.assertEqual((summary["allocated"], summary["available"]), (25, 5))
        self.check(teacher, "/api/v1/teacher/classes/" + first_class["id"], method="PUT",
                   body={"name": "7-А", "seats": 20})
        student_data, _ = self.check(teacher, "/api/v1/teacher/classes/" + first_class["id"] + "/students",
                                     201, method="POST", body={"students": [{"first_name": "Анна", "last_name": "Лісова"}]})
        student = student_data["items"][0]
        self.assertEqual(len(student["levels"]), 16)
        self.check(teacher, "/api/v1/teacher/students/" + student["id"] + "/levels/1",
                   method="PUT", body={"is_open": True})
        unity = Client()
        lookup, _ = self.check(unity, "/api/v1/unity/classes/lookup", method="POST", body={"pin": first_class["pin"]})
        self.assertEqual(lookup["students"][0]["public_id"], student["public_id"])
        session, _ = self.check(unity, "/api/v1/unity/sessions", 201, method="POST",
                                body={"pin": first_class["pin"], "student_id": student["id"]})
        self.check(unity, "/api/v1/unity/sessions", 409, method="POST",
                   body={"pin": first_class["pin"], "student_id": student["id"]})
        feed, _ = self.check(teacher, "/api/v1/teacher/notifications")
        self.assertEqual(feed["items"][-1]["kind"], "student_joined")
        self.assertEqual(feed["items"][-1]["payload"]["student_id"], student["id"])
        heartbeat, _ = self.check(unity, "/api/v1/unity/heartbeat", method="POST",
                                  headers={"Authorization": "Bearer " + session["token"]},
                                  body={"location": "level", "level": 1, "action": True, "completed_level": 1})
        self.assertTrue(heartbeat["levels"][0]["completed"])
        self.sql(f"UPDATE student_sessions SET last_seen=now()-interval '10 seconds', last_action=now()-interval '3 minutes' WHERE student_id='{student['id']}'::uuid;")
        details, _ = self.check(teacher, "/api/v1/teacher/students/" + student["id"])
        self.assertTrue(details["presence"]["idle"])
        self.assertGreaterEqual(details["played_seconds"], 9)
        self.check(unity, "/api/v1/unity/heartbeat", method="POST",
                   headers={"Authorization": "Bearer " + session["token"]},
                   body={"location": "level", "level": 1, "activity": "code", "action": True})
        details, _ = self.check(teacher, "/api/v1/teacher/students/" + student["id"])
        self.assertFalse(details["presence"]["idle"])
        self.assertGreaterEqual(details["played_seconds"], 9)
        self.check(teacher, "/api/v1/teacher/classes/" + first_class["id"] + "/levels",
                   method="PUT", body={"is_open": True, "level": 3})
        self.check(teacher, "/api/v1/teacher/classes/" + first_class["id"] + "/levels",
                   method="PUT", body={"is_open": False})
        details, _ = self.check(teacher, "/api/v1/teacher/students/" + student["id"])
        self.assertTrue(details["levels"][0]["completed"])
        self.assertFalse(any(level["is_open"] for level in details["levels"]))
        self.check(teacher, "/api/v1/teacher/students/" + student["id"], method="PUT",
                   body={"first_name": "Анна", "last_name": "Лісова"})
        self.check(unity, "/api/v1/unity/sessions", 204, method="DELETE",
                   headers={"Authorization": "Bearer " + session["token"]})
        public_session, _ = self.check(unity, "/api/v1/unity/sessions", 201, method="POST",
                                       body={"pin": first_class["pin"], "public_id": student["public_id"]})
        self.check(unity, "/api/v1/unity/heartbeat", 403, method="POST",
                   headers={"Authorization": "Bearer " + public_session["token"]},
                   body={"location": "level", "level": 2, "completed_level": 2})
        self.check(unity, "/api/v1/unity/sessions", 204, method="DELETE",
                   headers={"Authorization": "Bearer " + public_session["token"]})
        name_session, _ = self.check(unity, "/api/v1/unity/sessions", 201, method="POST",
                                     body={"pin": first_class["pin"], "first_name": "анна", "last_name": "лісова"})
        self.check(unity, "/api/v1/unity/sessions", 204, method="DELETE",
                   headers={"Authorization": "Bearer " + name_session["token"]})
        before_timeout, _ = self.check(teacher, "/api/v1/teacher/notifications")
        timeout_session, _ = self.check(unity, "/api/v1/unity/sessions", 201, method="POST",
                                        body={"pin": first_class["pin"], "student_id": student["id"]})
        self.sql(f"UPDATE student_sessions SET last_seen=now()-interval '2 minutes' WHERE student_id='{student['id']}'::uuid;")
        events, _ = self.check(teacher, "/api/v1/teacher/notifications?after=" + str(before_timeout["cursor"]))
        self.assertEqual([event["kind"] for event in events["items"]], ["student_joined", "student_left"])
        repeated, _ = self.check(teacher, "/api/v1/teacher/notifications?after=" + str(events["cursor"]))
        self.assertEqual(repeated["items"], [])
        self.check(teacher, "/api/v1/teacher/classes/" + first_class["id"], 204, method="DELETE")
        self.check(admin, url, method="PUT", body={**payload, "seats": 55})
        refreshed, _ = self.check(teacher, "/api/v1/teacher/auth/me")
        self.assertFalse(refreshed["first_login"])
        next_sign_in, _ = self.check(Client(), "/api/v1/teacher/auth/login", method="POST",
                                     body={"email": payload["recipient_email"], "password": TEACHER_PASSWORD})
        self.assertFalse(next_sign_in["first_login"])
        self.assertEqual(refreshed["license"]["seats"], 55)
        self.assertEqual(refreshed["profile_name"], payload["recipient_name"])
        self.assertTrue(any(a["changes"].get("seats") == {"old": 30, "new": 55}
                            for a in self.check(admin, url + "/activity")[0]))
        self.check(admin, f"/api/v1/licenses/{card['id']}/archive", method="POST")
        self.check(teacher, "/api/v1/teacher/auth/me", 401)
        self.check(admin, "/api/v1/license-cards", 201, method="POST", body=payload)

    def test_class_import_quota_and_unity_concurrency(self):
        admin = self.admin()
        payload = self.payload()
        payload["seats"] = 20
        card, _ = self.check(admin, "/api/v1/license-cards", 201, method="POST", body=payload)
        url = "/api/v1/license-cards/" + card["uuid"]
        messages = self.check(admin, url + "/messages")[0]
        token = next(message["body"].split("#setup/")[1] for message in messages if message["kind"] == "password_setup")
        first, second = Client(), Client()
        self.check(first, "/api/v1/teacher/auth/password", 204, method="POST",
                   body={"token": token, "password": TEACHER_PASSWORD})
        for client in (first, second):
            self.check(client, "/api/v1/teacher/auth/login", method="POST",
                       body={"email": payload["recipient_email"], "password": TEACHER_PASSWORD})
        class_id, student_id = str(uuid4()), str(uuid4())
        legacy = [{"id": class_id, "name": "7-А", "seats": 15, "pin": "512321",
                   "students": [{"id": student_id, "name": "Анна Лісова",
                                 "access": [[True] + [False] * 15, [True] * 16, [False] * 16],
                                 "done": [1, 3, 0]}]}]
        for _ in range(2):
            self.check(first, "/api/v1/teacher/classes/import", method="POST", body=legacy)
        result, _ = self.check(first, "/api/v1/teacher/classes")
        self.assertEqual((result["total"], result["allocated"], result["available"]), (1, 15, 5))
        imported, _ = self.check(first, "/api/v1/teacher/students/" + student_id)
        self.assertTrue(imported["levels"][0]["is_open"])
        self.assertTrue(imported["levels"][0]["completed"])
        with ThreadPoolExecutor(max_workers=2) as executor:
            outcomes = list(executor.map(lambda client: client.request(
                "/api/v1/teacher/classes", method="POST", body={"name": "Parallel", "seats": 5})[0],
                (first, second)))
        self.assertEqual(sorted(outcomes), [201, 409])
        with ThreadPoolExecutor(max_workers=2) as executor:
            outcomes = list(executor.map(lambda _: Client().request(
                "/api/v1/unity/sessions", method="POST",
                body={"pin": "512321", "student_id": student_id})[0], range(2)))
        self.assertEqual(sorted(outcomes), [201, 409])
        self.sql(f"""
            INSERT INTO students(class_id, first_name, last_name)
            SELECT '{class_id}'::uuid, 'Навантаження', 'Учень ' || n
            FROM generate_series(1,10000) AS n;
        """)
        found, _ = self.check(first, "/api/v1/teacher/students?q=" + quote("Учень 10000"))
        self.assertEqual(len(found["items"]), 1)
        self.sql(f"DELETE FROM students WHERE class_id='{class_id}'::uuid AND first_name='Навантаження';")
        self.check(first, "/api/v1/teacher/classes/" + class_id + "/students", 201, method="POST",
                   body={"students": [{"first_name": "Олег", "last_name": "Коваль"}]})
        self.check(first, "/api/v1/teacher/classes/" + class_id, 409, method="PUT",
                   body={"name": "7-А", "seats": 1})

    def test_collision_both_roles_and_identical_contacts(self):
        admin = self.admin()
        payload = self.payload()
        payload["recipient_email"] = payload["leader_email"]
        card, _ = self.check(admin, "/api/v1/license-cards", 201, method="POST", body=payload)
        mail = self.check(admin, "/api/v1/license-cards/" + card["uuid"] + "/messages")[0]
        self.assertEqual(len(mail), 1)
        another = self.payload()
        another["recipient_email"] = payload["leader_email"].upper()
        error, _ = self.check(admin, "/api/v1/license-cards", 409, method="POST", body=another)
        self.assertEqual(error["detail"]["field"], "recipient_email")

    def test_concurrent_cross_role_conflict(self):
        shared = f"shared-{uuid4().hex}@example.com"
        first, second = self.payload(), self.payload()
        first["leader_email"] = shared
        second["recipient_email"] = shared
        clients = [self.admin(), self.admin()]
        with ThreadPoolExecutor(max_workers=2) as executor:
            statuses = list(executor.map(
                lambda item: item[0].request("/api/v1/license-cards", method="POST", body=item[1])[0],
                zip(clients, [first, second]),
            ))
        self.assertEqual(sorted(statuses), [201, 409])

    def test_legacy_record_has_uuid_and_missing_details(self):
        admin = self.admin()
        _, old = self.license(admin)
        card = self.check(admin, "/api/v1/license-cards/" + old["uuid"])[0]
        self.assertEqual(card["leader_email"], old["teacher_email"])
        self.assertIsNone(card["leader_name"])
        self.assertIsNone(card["countries"])
        self.assertEqual(self.check(admin, "/api/v1/licenses/" + str(old["id"]))[0]["uuid"], old["uuid"])

    def test_idempotency_prevents_duplicate_messages(self):
        admin = self.admin()
        payload = self.payload()
        key = str(uuid4())
        opts = {"method": "POST", "body": payload, "headers": {"Idempotency-Key": key}}
        first, _ = self.check(admin, "/api/v1/license-cards", 201, **opts)
        second, _ = self.check(admin, "/api/v1/license-cards", 201, **opts)
        self.assertEqual(first["uuid"], second["uuid"])
        self.assertEqual(len(self.check(admin, "/api/v1/license-cards/" + first["uuid"] + "/messages")[0]), 2)
        self.check(admin, "/api/v1/license-cards", 409,
                   method="POST", body={**payload, "seats": 31}, headers={"Idempotency-Key": key})

    def test_upgrade_existing_schema_preserves_data_and_sessions(self):
        from pathlib import Path
        schema = "migration_" + uuid4().hex
        old1 = Path("backend/migrations/001_admin.sql").read_text()
        old2 = Path("backend/migrations/002_teachers.sql").read_text()
        upgrade = Path("backend/migrations/003_license_cards.sql").read_text()
        self.sql(f"""
          CREATE SCHEMA {schema};
          SET search_path TO {schema}, public;
          {old1}
          {old2}
          INSERT INTO licenses (company,teacher_email,seats,created_at,updated_at)
            VALUES ('Old','old@example.com',10,now(),now());
          INSERT INTO teachers (id,email,password_hash)
            VALUES ('11111111-1111-1111-1111-111111111111','old@example.com','hash');
          INSERT INTO teacher_sessions (token_hash,teacher_id,license_id,expires_at)
            VALUES ('\\x01','11111111-1111-1111-1111-111111111111',1,now()+interval '1 day');
          INSERT INTO license_events (license_id,action,actor_login,occurred_at,company,teacher_email,seats)
            VALUES (1,'created','admin',now(),'Old','old@example.com',10);
          {upgrade}
          DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM licenses WHERE id=1 AND uuid IS NOT NULL
                           AND teacher_email='old@example.com' AND leader_email='old@example.com') OR
               NOT EXISTS (SELECT 1 FROM teacher_sessions WHERE license_id=1) OR
               NOT EXISTS (SELECT 1 FROM license_events WHERE license_id=1) THEN
              RAISE EXCEPTION 'migration lost legacy records';
            END IF;
          END $$;
          RESET search_path;
          DROP SCHEMA {schema} CASCADE;
        """)

    def test_failed_delivery_retry_is_audited_and_idempotent(self):
        admin, anonymous = self.admin(), Client()
        payload = self.payload()
        payload["recipient_email"] = "delivery-fail@example.com"
        card, _ = self.check(admin, "/api/v1/license-cards", 201, method="POST", body=payload)
        path = "/api/v1/license-cards/" + card["uuid"]
        messages = self.check(admin, path + "/messages")[0]
        recipient = next(item for item in messages if item["kind"] == "password_setup")
        self.assertEqual(recipient["status"], "failed")
        self.assertTrue(recipient["error"])
        self.assertIsNone(recipient["body"])
        self.assertEqual(next(item for item in messages if item["kind"] == "license_assigned")["status"], "sent")
        retry_path = path + "/messages/" + str(recipient["id"]) + "/retry"
        self.check(anonymous, retry_path, 401, method="POST")
        self.check(admin, retry_path, 403, method="POST", headers={"Origin": "https://outside.example"})
        result = self.check(admin, retry_path, method="POST")[0]
        self.assertEqual(result["status"], "sent")
        self.assertIsNone(result["error"])
        token = result["body"].split("#setup/")[1]
        self.assertEqual(self.check(admin, retry_path, method="POST")[0], result)
        activity = self.check(admin, path + "/activity")[0]
        self.assertEqual([entry["action"] for entry in activity].count("message_failed"), 1)
        self.assertEqual([entry["action"] for entry in activity].count("message_sent"), 2)
        self.assertNotIn(token, str(activity))
        self.check(anonymous, "/api/v1/teacher/auth/password", 204, method="POST",
                   body={"token": token, "password": TEACHER_PASSWORD})
        self.check(admin, "/api/v1/licenses/" + str(card["id"]) + "/archive", method="POST")

    def test_retry_does_not_revive_archived_license(self):
        admin = self.admin()
        payload = self.payload()
        payload["recipient_email"] = "delivery-fail@example.com"
        card = self.check(admin, "/api/v1/license-cards", 201, method="POST", body=payload)[0]
        path = "/api/v1/license-cards/" + card["uuid"]
        failed = next(message for message in self.check(admin, path + "/messages")[0] if message["status"] == "failed")
        self.check(admin, "/api/v1/licenses/" + str(card["id"]) + "/archive", method="POST")
        self.check(admin, path + "/messages/" + str(failed["id"]) + "/retry", 409, method="POST")

    def test_message_link_hidden_when_used_replaced_expired_or_archived(self):
        admin, teacher = self.admin(), Client()
        payload = self.payload()
        card = self.check(admin, "/api/v1/license-cards", 201, method="POST", body=payload)[0]
        path = "/api/v1/license-cards/" + card["uuid"]
        def password_message():
            return next(item for item in self.check(admin, path + "/messages")[0]
                        if item["kind"] == "password_setup")
        original = password_message()
        token = original["body"].split("#setup/")[1]
        self.check(teacher, "/api/v1/teacher/auth/password", 204, method="POST",
                   body={"token": token, "password": TEACHER_PASSWORD})
        self.assertIsNone(password_message()["body"])
        self.assertIsNone(self.check(admin, path + "/messages/" + str(original["id"]) + "/retry",
                                     method="POST")[0]["body"])

        different = self.payload()
        self.check(admin, path, method="PUT", body={**payload, "recipient_email": different["recipient_email"]})
        latest = [item for item in self.check(admin, path + "/messages")[0] if item["kind"] == "password_setup"][-1]
        self.assertIsNotNone(latest["body"])
        self.check(admin, "/api/v1/licenses/" + str(card["id"]) + "/teacher-setup", 201, method="POST")
        self.assertIsNone([item for item in self.check(admin, path + "/messages")[0]
                           if item["id"] == latest["id"]][0]["body"])

    def test_expiry_rejects_non_iso_input(self):
        admin = self.admin()
        for invalid in (1795737600, "2026-02-29", "01.01.2028"):
            with self.subTest(invalid=invalid):
                self.check(admin, "/api/v1/license-cards", 422, method="POST",
                           body={**self.payload(), "expires_on": invalid})
