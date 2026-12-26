#!/usr/bin/python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Grekto-dev
# https://developer.apple.com/documentation/weatherkitrestapi/request-authentication-for-weatherkit-rest-api
"""Token de desenvolvedor do WeatherKit (JWT ES256).

Uso: apple_jwt.py TEAMID SERVICEID KEYID /caminho/AuthKey_KEYID.p8

Imprime só o token na saída padrão. Erros vão para stderr, sem nada do conteúdo da chave.
"""
import base64
import json
import os
import sys
import time
from urllib.parse import unquote, urlparse

LIFETIME = 3600             # segundos
MAX_KEY_BYTES = 16384       # um .p8 tem poucas centenas de bytes


class Failure(Exception):
    """Mensagem segura para mostrar: nunca inclui o que foi lido do arquivo."""


def b64url(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def load_key(path):
    try:
        from cryptography.hazmat.primitives.asymmetric import ec
        from cryptography.hazmat.primitives.serialization import load_pem_private_key
    except ImportError:
        raise Failure("falta a biblioteca Python \"cryptography\"") from None
    if path.startswith("file://"):      # o seletor de arquivos pode entregar um URI
        path = unquote(urlparse(path).path)
    path = os.path.expanduser(path)
    if not os.path.isfile(path):
        raise Failure("arquivo da chave privada não encontrado")
    try:
        with open(path, "rb") as handle:
            data = handle.read(MAX_KEY_BYTES + 1)
    except OSError:
        raise Failure("não foi possível ler o arquivo da chave privada") from None
    try:
        if len(data) > MAX_KEY_BYTES:
            raise ValueError
        key = load_pem_private_key(data, password=None)
    except Exception:       # a mensagem original pode citar o conteúdo do arquivo
        raise Failure("o arquivo não é uma chave privada .p8 válida") from None
    if not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(key.curve, ec.SECP256R1):
        raise Failure("a chave privada não é EC P-256 (ES256)")
    return key


def token(team_id, service_id, key_id, path, now=None):
    team_id, service_id, key_id = team_id.strip(), service_id.strip(), key_id.strip()
    if not (team_id and service_id and key_id):
        raise Failure("Team ID, Service ID e Key ID são obrigatórios")
    key = load_key(path)
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

    issued = int(time.time() if now is None else now)
    header = {"alg": "ES256", "kid": key_id, "id": f"{team_id}.{service_id}"}
    claims = {"iss": team_id, "iat": issued, "exp": issued + LIFETIME, "sub": service_id}
    message = ".".join(b64url(json.dumps(part, separators=(",", ":")).encode()) for part in (header, claims))
    # O JWS quer r||s com 32 bytes cada; a biblioteca assina em DER.
    r, s = decode_dss_signature(key.sign(message.encode("ascii"), ec.ECDSA(hashes.SHA256())))
    return f"{message}.{b64url(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"


def main(argv):
    if len(argv) != 4:
        print("uso: apple_jwt.py TEAMID SERVICEID KEYID /caminho/AuthKey.p8", file=sys.stderr)
        return 2
    try:
        print(token(*argv))
    except Failure as error:
        print(f"apple_jwt: {error}", file=sys.stderr)
        return 1
    except Exception as error:      # sem rastreamento: ele poderia expor dados da chave
        print(f"apple_jwt: falha ao assinar ({type(error).__name__})", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
