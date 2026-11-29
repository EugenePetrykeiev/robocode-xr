import unittest
from datetime import date

from fastapi import HTTPException
from pydantic import ValidationError

from backend.auth import password_matches, passwords, token_hash
from backend.licenses import LicenseInput
from backend.teachers import SetPassword, TeacherLogin


class LicenseValidationTests(unittest.TestCase):
    fields = {"company": "  Академія XR  ", "teacher_email": " Teacher@Example.com ", "seats": 25}

    def test_normalization_and_perpetual(self):
        payload = LicenseInput(**self.fields, expires_on=None)
        self.assertEqual((payload.company, payload.teacher_email), ("Академія XR", "teacher@example.com"))
        self.assertIsNone(payload.expiry(date(2026, 11, 26)))
        self.assertIsNone(LicenseInput(**self.fields, duration="perpetual").expiry(date(2026, 11, 26)))

    def test_calendar_presets(self):
        cases = [
            ("10d", date(2026, 12, 28), date(2027, 1, 7)),
            ("1m", date(2028, 1, 31), date(2028, 2, 29)),
            ("3m", date(2026, 11, 30), date(2027, 2, 28)),
            ("6m", date(2026, 8, 31), date(2027, 2, 28)),
            ("1y", date(2028, 2, 29), date(2029, 2, 28)),
            ("2y", date(2028, 2, 29), date(2030, 2, 28)),
            ("3y", date(2028, 2, 29), date(2031, 2, 28)),
        ]
        for preset, today, expected in cases:
            with self.subTest(preset=preset):
                self.assertEqual(LicenseInput(**self.fields, duration=preset).expiry(today), expected)

    def test_expiry_includes_today(self):
        payload = LicenseInput(**self.fields, expires_on="2026-11-26")
        self.assertEqual(payload.expiry(date(2026, 11, 26)), date(2026, 11, 26))
        with self.assertRaises(HTTPException) as error:
            payload.expiry(date(2026, 11, 27))
        self.assertEqual(error.exception.status_code, 422)

    def test_invalid_license_payloads(self):
        for data in (
            {"seats": 0}, {"seats": 101}, {"seats": "10"}, {"seats": 1.5}, {"seats": True},
            {"company": " "}, {"company": "X" * 51}, {"teacher_email": "invalid"},
            {"expires_on": "2026-02-29"}, {"expires_on": 1795737600},
            {"duration": "1m"}, {"duration": None}, {"extra": True},
        ):
            with self.subTest(fields=data), self.assertRaises(ValidationError):
                LicenseInput(**{**self.fields, "expires_on": None, **data})
        with self.assertRaises(ValidationError):
            LicenseInput(**self.fields)


class CredentialsTests(unittest.TestCase):
    def test_teacher_normalization_and_password_input(self):
        self.assertEqual(TeacherLogin(email=" Teacher@Example.com ", password="example").email, "teacher@example.com")
        for token, password in (("invalid", "long-enough-password"), ("a" * 43, "too short")):
            with self.subTest(token_length=len(token)), self.assertRaises(ValidationError):
                SetPassword(token=token, password=password)

    def test_password_and_session_hashes(self):
        password = "test-password-only"
        encoded = passwords.hash(password)
        self.assertTrue(encoded.startswith("$argon2id$"))
        self.assertTrue(password_matches(encoded, password))
        self.assertFalse(password_matches(encoded, "wrong-password"))
        self.assertEqual(len(token_hash(password)), 32)
        self.assertEqual(token_hash(password), token_hash(password))
        self.assertNotEqual(token_hash(password), token_hash("other-token"))


class LicenseCardValidationTests(unittest.TestCase):
    def test_requires_countries_and_complete_recipient(self):
        from backend.license_cards import CardInput

        data = {"company": "XR", "leader_name": "Name", "leader_email": "boss@example.com",
                "countries": ["UA"], "seats": 5, "expires_on": None}
        self.assertEqual(CardInput(**data).leader_email, "boss@example.com")
        for changes in ({"countries": []}, {"countries": ["ZZ"]}, {"countries": ["UA", "UA"]},
                        {"recipient_email": "teacher@example.com"}, {"leader_name": " "},
                        {"expires_on": 1700000000}):
            with self.subTest(changes=changes), self.assertRaises(ValidationError):
                CardInput(**{**data, **changes})
