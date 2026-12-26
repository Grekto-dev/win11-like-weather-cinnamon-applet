#!/usr/bin/python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
"""providers/apple_jwt.py com chaves descartáveis geradas aqui:  python3 tests/providers/test_apple_jwt.py"""
import base64
import json
import os
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

HELPER = Path(__file__).resolve().parents[2] / "providers" / "apple_jwt.py"
TEAM, SERVICE, KEY_ID = "DEF123GHIJ", "com.example.weatherkit-client", "ABC123DEFG"


def pem(key):
    return key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                             serialization.NoEncryption())


def decode(part):
    return base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))


def run(*args):
    return subprocess.run(["/usr/bin/python3", str(HELPER), *args], capture_output=True, text=True, timeout=30)


class AppleJwt(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.path = self.write(f"AuthKey_{KEY_ID}.p8", pem(self.key))

    def write(self, name, data):
        path = self.folder / name
        path.write_bytes(data)
        return str(path)

    def test_token_and_signature(self):
        before = int(time.time())
        for _ in range(20):         # r e s com zeros à esquerda ainda têm de ocupar 32 bytes
            result = run(TEAM, SERVICE, KEY_ID, self.path)
            self.assertEqual((result.returncode, result.stderr), (0, ""))
            self.assertEqual(result.stdout.count("\n"), 1)
            header, claims, signature = result.stdout.strip().split(".")
            self.assertNotIn("=", result.stdout)
            raw = decode(signature)
            self.assertEqual(len(raw), 64)
            der = encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
            self.key.public_key().verify(der, f"{header}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))
        self.assertEqual(json.loads(decode(header)), {"alg": "ES256", "kid": KEY_ID, "id": f"{TEAM}.{SERVICE}"})
        claims = json.loads(decode(claims))
        self.assertEqual(sorted(claims), ["exp", "iat", "iss", "sub"])
        self.assertEqual((claims["iss"], claims["sub"]), (TEAM, SERVICE))
        self.assertTrue(before <= claims["iat"] <= int(time.time()))
        self.assertEqual(claims["exp"] - claims["iat"], 3600)

    def test_file_uri(self):
        path = self.write("com espaço.p8", pem(self.key))
        result = run(TEAM, SERVICE, KEY_ID, Path(path).as_uri())
        self.assertEqual((result.returncode, result.stderr), (0, ""))

    def fails(self, *args, secret=b""):
        result = run(*args)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")
        self.assertTrue(result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        for line in secret.decode(errors="ignore").splitlines():
            self.assertNotIn(line, result.stderr)
        return result.stderr

    def test_errors_never_show_the_key(self):
        good = pem(self.key)
        bad = {
            "truncada.p8": good[:100],
            "texto.p8": b"SEGREDO-QUE-NAO-PODE-SAIR\n",
            "p384.p8": pem(ec.generate_private_key(ec.SECP384R1())),
            "rsa.p8": pem(rsa.generate_private_key(public_exponent=65537, key_size=2048)),
            "grande.p8": good + b"x" * 20000,
        }
        for name, data in bad.items():
            with self.subTest(name):
                self.fails(TEAM, SERVICE, KEY_ID, self.write(name, data), secret=data[:2000])
        self.fails(TEAM, SERVICE, KEY_ID, os.path.join(self.folder, "nao-existe.p8"))
        self.fails(TEAM, SERVICE, KEY_ID, str(self.folder))
        self.fails(TEAM, "", KEY_ID, self.path)
        self.assertIn("uso:", self.fails(TEAM, SERVICE, KEY_ID))


if __name__ == "__main__":
    unittest.main()
