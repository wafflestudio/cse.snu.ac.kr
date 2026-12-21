#!/bin/bash
# 업로드 파일(첨부·사진)을 restic 으로 staging 호스트에 백업한다. ops 컨테이너 안에서 crond 가 부른다.
# DB 덤프에는 파일 이름만 있어서, 이게 없으면 prod 디스크를 잃을 때 첨부가 전부 사라진다.
set -euo pipefail

# compose.ops.yml 이 정한다(기본값을 여기서 또 정하면 두 곳이 갈라진다).
: "${METRICS_DIR:?compose.ops.yml 이 넣어준다}"
: "${UPLOADS_HOST:?compose.ops.yml 이 넣어준다 (예: csebackup@168.107.16.249)}"
: "${UPLOADS_DIRS:?compose.ops.yml 이 넣어준다 (공백으로 나눈 경로)}"
: "${RESTIC_CACHE_DIR:?compose.ops.yml 이 넣어준다}"

KEY=/secrets/backup_uploads # 받는 쪽 command= 로 uploads-receive.sh 만 도는 전용 키
export RESTIC_PASSWORD_FILE=/secrets/uploads_restic.pass
# 받는 쪽이 강제 명령으로 rclone 의 restic 서버를 연다. restic 은 rclone.program 을 실행해
# stdio 로 말하므로, ssh 로 그 강제 명령에 붙는 작은 래퍼를 프로그램으로 준다.
export RESTIC_REPOSITORY=rclone:uploads
SSH_WRAPPER=/opt/ops/uploads-ssh.sh
STATS=

restic_() {
    restic -o rclone.program="$SSH_WRAPPER" "$@"
}

backup() {
    [ -r "$KEY" ] || { echo "SSH 키를 읽을 수 없다: $KEY" >&2; exit 1; }
    [ -s "$RESTIC_PASSWORD_FILE" ] || { echo "restic 비밀번호가 없다: $RESTIC_PASSWORD_FILE (ops/README.md)" >&2; exit 1; }
    local d
    for d in $UPLOADS_DIRS; do
        # 마운트가 빠져 빈 폴더를 백업하면 "성공"으로 끝난다. 그 반대를 막는다.
        [ -n "$(find "$d" -mindepth 1 -maxdepth 1 -print -quit)" ] || { echo "비어 있다: $d" >&2; exit 1; }
    done

    # 저장소는 사람이 처음 한 번 만든다(README). 여기서 init 하면 비밀번호가 어긋났을 때
    # 새 저장소를 조용히 만들어 버린다.
    # shellcheck disable=SC2086 # UPLOADS_DIRS 는 일부러 나눈다
    restic_ backup --no-scan --host csereal-prod --tag uploads $UPLOADS_DIRS
    STATS=$(restic_ stats latest --mode raw-data --json)
    echo "$(date -Is) 업로드 백업 완료 → $UPLOADS_HOST"
}

# 실패하면 이 함수에 도달하지 않아 값이 늙는다 — 그게 신호다.
write_heartbeat() {
    [ -d "$METRICS_DIR" ] || return 0
    local size
    size=$(printf '%s' "$STATS" | sed -n 's/.*"total_size":\([0-9]*\).*/\1/p')
    local t="$METRICS_DIR/uploads_backup.prom"
    {
        echo "# HELP csereal_uploads_backup_last_success_timestamp_seconds 마지막 업로드 파일 백업 성공 시각"
        echo "# TYPE csereal_uploads_backup_last_success_timestamp_seconds gauge"
        echo "csereal_uploads_backup_last_success_timestamp_seconds $(date +%s)"
        echo "# HELP csereal_uploads_backup_repo_bytes 최신 스냅샷이 저장소에서 차지하는 크기(압축·중복 제거 뒤)"
        echo "# TYPE csereal_uploads_backup_repo_bytes gauge"
        echo "csereal_uploads_backup_repo_bytes ${size:-0}"
    } >"$t.tmp"
    mv "$t.tmp" "$t"
}

backup
write_heartbeat
