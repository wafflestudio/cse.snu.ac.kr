#!/bin/bash
# 업로드 파일 백업을 "받는 쪽"(staging 호스트)에서 도는 SSH 강제 명령(forced command).
# prod 의 uploads-backup.sh(restic)가 이 키로 들어오면 보낸 명령과 상관없이 이것만 돈다.
#
# 설치는 infra/ops/README.md "업로드 파일 백업". authorized_keys 한 줄:
#   restrict,command="/usr/local/bin/csereal-uploads-receive" ssh-ed25519 AAAA... csereal-uploads
#
# restic 저장소를 rclone 의 restic 서버로 stdio 에 연다. --append-only 라 이 키로는 스냅샷·데이터를
# 지우거나 덮어쓸 수 없다(잠금 파일만 지울 수 있다). prod 가 털려도 받아 둔 백업은 남는다.
# 정리(forget·prune)는 여기서 하지 않는다 — 업로드는 추가만 되어 거의 늘지 않고, 정리하려면
# 저장소 비밀번호가 이 호스트에 있어야 한다(받는 쪽엔 암호문만 둔다는 원칙이 깨진다).
set -euo pipefail
umask 077

DIR="${UPLOADS_RECEIVE_DIR:-$HOME/uploads-from-prod}"
mkdir -p "$DIR"

# -q: 설정 파일이 없다는 NOTICE 가 매번 restic 출력에 섞이지 않게
exec rclone serve restic -q --stdio --append-only "$DIR"
