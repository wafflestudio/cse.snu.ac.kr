# 예약 실행되는 운영 작업(백업)을 담는 컨테이너.
FROM alpine:3.20

# docker-cli: DB 컨테이너 안 mysqldump 호출  ·  openssh-client: 오프사이트 복사
# tzdata: 스케줄과 파일명 날짜가 KST 기준  ·  openssl: 인증서 만료 확인  ·  age: 오프사이트 복사본 암호화
# restic: 업로드 파일 백업
RUN apk add --no-cache bash docker-cli openssh-client tzdata coreutils findutils openssl age restic

COPY db-backup.sh backup-offsite.sh uploads-backup.sh uploads-ssh.sh tls-expiry.sh /opt/ops/
RUN chmod +x /opt/ops/*.sh

# crond 스케줄.  분 시 일 월 요일  명령
RUN printf '%s\n' \
    '0 0 * * * /opt/ops/db-backup.sh' \
    '30 0 * * * /opt/ops/backup-offsite.sh' \
    '0 1 * * * /opt/ops/uploads-backup.sh' \
    '0 9 * * * /opt/ops/tls-expiry.sh' >/etc/crontabs/root

# -f 포그라운드, -d 8 로 로그를 stdout 으로
CMD ["crond", "-f", "-d", "8"]
