#!/bin/sh
# restic 의 rclone.program. 받는 쪽 키가 command= 로 묶여 있어 restic 이 붙이는 인자
# (serve restic --stdio …)는 쓰이지 않으니 버리고, 그 강제 명령에 붙기만 한다.
# -T: 터미널을 달라고 하지 않는다(stdio 로만 말한다).  accept-new: 첫 접속만 받아들이고 이후 호스트 키 변경은 거부한다.
exec ssh -T -i /secrets/backup_uploads -o StrictHostKeyChecking=accept-new \
    -o ConnectTimeout=20 -o BatchMode=yes -o ServerAliveInterval=30 "$UPLOADS_HOST"
