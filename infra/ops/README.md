# ops — 예약 작업(백업·지표)

`compose.ops.yml` 의 `csereal_ops` 컨테이너 하나가 crond 로 아래 스크립트를 돌린다. 스케줄은 `Dockerfile`.
앱 배포(`host-deploy.sh`)와 따로 손으로 올린다 — 이 디렉터리가 정본이니 호스트에서 직접 고치지 말 것.

```bash
# prod 호스트, compose.ops.yml 을 둔 디렉터리에서(../secrets·../database 가 닿는 곳)
docker compose -f compose.ops.yml up -d --build
docker exec csereal_ops /opt/ops/<스크립트>.sh   # 한 번 손으로 돌려 볼 때
```

| 스크립트 | 언제(KST) | 하는 일 | 지표(node_exporter 텍스트 수집기) |
|---|---|---|---|
| `db-backup.sh` | 00:00 | DB 덤프 → `~/database/backup`, 30일 | `csereal_db_backup_*` |
| `backup-offsite.sh` | 00:30 | 덤프를 staging 호스트로 복사 | `csereal_backup_offsite_*` |
| `uploads-backup.sh` | 01:00 | 업로드 파일(`~/app/files`·`~/app/cse-files`)을 restic 으로 staging 호스트에 | `csereal_uploads_backup_*` |
| `tls-expiry.sh` | 09:00 | 443 인증서 만료 시각 | `csereal_tls_not_after_*` |

`backup-receive.sh`·`uploads-receive.sh` 는 ops 컨테이너가 아니라 **받는 쪽 호스트**에 설치하는 스크립트다(아래).

## 오프사이트 백업

```
prod  ~/database/backup/mysqldump-DATE.gz (평문, 30일)
        │ csereal_ops: backup-offsite.sh
        │   age -R /secrets/backup_age.pub  → 암호문
        └─ssh(전용 키 /secrets/backup_offsite)──> staging 168.107.16.249  csebackup 계정
             list · put NAME · sha256 NAME · prune      authorized_keys: restrict,command=…
                                                          └─ /usr/local/bin/csereal-backup-receive (= backup-receive.sh)
                                                               └─ ~csebackup/db-backup-from-prod/mysqldump-DATE.gz.age (30일)
```

받는 곳은 **staging 호스트와 같은 기계**다(`compose.ops.yml` 의 `OFFSITE_HOST` 와 `staging.env` 의 `SSH_HOST` 가 같다).
학외 클라우드라 prod 와 다른 장애 영역이라는 게 장점이고, staging 앱(밖에서 mock-login 이 열려 있다)과
디스크를 같이 쓴다는 게 약점이다.

### 키 권한을 줄인 이유와 방식

예전에는 prod 의 백업 키가 staging 의 `ubuntu` 계정(배포 계정, docker 그룹 = 사실상 root)에 그냥 붙었다.
prod 가 털리면 그 키로 staging 셸을 얻고, 받아 둔 백업도 지울 수 있었다.

지금은 받는 쪽 `authorized_keys` 가 키를 강제 명령 하나로 묶는다.

- `restrict` — 포트·에이전트·X11 포워딩과 pty 를 끈다.
- `command=` — 보낸 쪽이 무엇을 쓰든 `backup-receive.sh` 만 돈다. 보낸 명령은 `SSH_ORIGINAL_COMMAND` 로만 전달되고,
  스크립트는 셸로 해석하지 않고 `list`·`put`·`sha256`·`prune` 네 개만 받는다.
- `put` 은 이름을 `mysqldump-YYYY-MM-DD…` 꼴, 최근 7일 날짜로만 받고 **이미 있는 파일은 덮어쓰지 않는다**.
  미래 날짜를 미리 만들어 진짜 백업을 막는 것도 날짜 검사가 막는다.
- 지우기는 `prune` 하나, 기간(30일)은 받는 쪽 스크립트에 있다. 보내는 쪽 키로는 최근 백업을 지울 수 없다.
- 전용 계정 `csebackup` 은 docker 그룹이 아니고, `.ssh` 와 `authorized_keys` 는 root 소유라 스크립트가 뚫려도 키를 더할 수 없다.

rrsync 를 쓰지 않은 이유: 보내는 쪽이 rsync 가 아니라 `ssh … <파일` 이고, rrsync 는 경로만 가둘 뿐
그 안에서 덮어쓰기·지우기를 막지 못한다.

### 암호화

staging 은 학외 클라우드이고 앱과 디스크를 같이 쓴다. 그래서 그쪽엔 **암호문만** 둔다.
prod 가 복사 직전에 age 공개키로 암호화하고(`backup-offsite.sh`), 받는 쪽은 `age-encryption.org/v1` 머리가
없는 파일과 `.gz.age` 가 아닌 이름을 거절한다(`backup-receive.sh`). 보내는 쪽 설정이 어긋나도 평문이 남지 않는다.

**개인키는 어느 서버에도 두지 않는다.** prod 에는 공개키만 있으니 prod 가 털려도 staging 의 사본은 못 푼다.
반대로 개인키를 잃으면 오프사이트 사본 전부가 쓸모없어진다 — 보관이 이 방식의 전부다.

#### 키 만들기·보관 (사람이, 한 번)

```bash
# 자기 노트북에서(서버 아님). brew install age / apt install age
age-keygen -o csereal-backup-<이름>.key        # 출력의 "Public key: age1…" 이 공개키
```

- 개인키 파일은 팀 비밀번호 관리자(와플 공용 금고 등)에 넣고, 오프라인 사본을 하나 더 둔다. 노트북의 파일은 지운다.
- 관리자 두 명이 각자 키를 만들어 공개키를 둘 다 넣는 것을 권한다(한 줄에 하나). 어느 한 개인키로도 풀린다 — 한 사람이 떠나도 복구가 된다.
- prod 호스트 `~/secrets/backup_age.pub` 에 공개키 줄(`age1…`)을 쓴다. 없으면 복사가 실패하고 경보가 울린다.
- 키를 바꾸면(사람이 바뀌는 등) 공개키 파일만 고친다. 이미 올라간 사본은 옛 키로만 풀리니 옛 개인키는 30일 더 둔다.

#### 바꾸는 순서

1. 키를 만들고 prod `~/secrets/backup_age.pub` 를 둔다.
2. staging 에 새 `backup-receive.sh` 를 다시 설치한다(아래 `sudo install …` 줄). **이 스크립트가 바뀔 때마다 다시 설치해야 한다** — 배포가 덮어 주지 않는다.
3. prod ops 를 다시 빌드하고 `docker exec csereal_ops /opt/ops/backup-offsite.sh` 로 한 번 돌린다.
4. 아래 "오프사이트 사본 복구"로 한 번 풀어 본다. 풀리는 것을 보기 전까지는 백업이 있다고 말하지 않는다.
5. staging 에 남은 옛 평문 사본(`mysqldump-*.gz`)은 30일 뒤 `prune` 이 지우지만, 4 가 끝나면 손으로 지우는 것을 권한다:
   `sudo find ~csebackup/db-backup-from-prod -name 'mysqldump-*.gz' -delete`

#### 오프사이트 사본 복구

prod 의 `~/database/backup` 이 살아 있으면 그쪽이 먼저다(루트 README "DB 백업 복원"). prod 디스크를 잃었을 때:

```bash
# 개인키가 있는 기계에서. csebackup 은 셸이 없으니 ubuntu 로 sudo 해서 꺼낸다.
ssh ubuntu@168.107.16.249 'sudo ls /home/csebackup/db-backup-from-prod'
ssh ubuntu@168.107.16.249 'sudo cat /home/csebackup/db-backup-from-prod/mysqldump-YYYY-MM-DD.gz.age' >dump.gz.age

docker run -d --name restore-test -e MYSQL_ROOT_PASSWORD=x -e MYSQL_DATABASE=csereal mysql:8.0
age -d -i csereal-backup-<이름>.key dump.gz.age | gunzip | docker exec -i restore-test mysql -uroot -px csereal
```

풀린 평문(`gunzip` 결과)을 파일로 남기지 않는다. 운영 DB 에 넣을 때도 같은 파이프를 `csereal_db_container` 로 돌린다.

### 받는 쪽 설치 (사람이 staging 호스트에서, 한 번)

**순서가 중요하다.** 받는 쪽을 먼저 만들고 그다음 prod ops 를 다시 빌드한다. 거꾸로 하면 그 사이 복사가 실패한다
(25시간 뒤 "오프사이트 백업이 25시간 넘게 성공하지 않았다" 경보).

```bash
# staging (ssh ubuntu@168.107.16.249). 래퍼는 이 브랜치가 develop 에 들어간 뒤 배포 클론에 있다.
sudo adduser --disabled-password --gecos '' --shell /bin/sh csebackup   # 셸이 nologin 이면 command= 도 못 돈다
sudo install -o root -g root -m 755 ~/build/cse.snu.ac.kr/infra/ops/backup-receive.sh /usr/local/bin/csereal-backup-receive

# 받아 둔 백업을 새 계정으로 옮긴다
sudo mv ~ubuntu/db-backup-from-prod ~csebackup/
sudo chown -R csebackup:csebackup ~csebackup/db-backup-from-prod && sudo chmod 700 ~csebackup/db-backup-from-prod

# 키 등록. 공개키는 prod 에서: ssh-keygen -y -f ~/secrets/backup_offsite
sudo install -d -o root -g root -m 755 ~csebackup/.ssh
echo 'restrict,command="/usr/local/bin/csereal-backup-receive" ssh-ed25519 AAAA…(prod 공개키) csereal-backup' |
    sudo tee ~csebackup/.ssh/authorized_keys >/dev/null
sudo chmod 644 ~csebackup/.ssh/authorized_keys

# ubuntu 계정에서 옛 백업 키 줄을 지운다(지문으로 찾는다: ssh-keygen -lf ~/.ssh/authorized_keys)
```

그다음 prod 에서 이 디렉터리와 `compose.ops.yml` 을 올리고 다시 빌드한 뒤 확인한다.

```bash
docker compose -f compose.ops.yml up -d --build
docker exec csereal_ops ssh -i /secrets/backup_offsite -o StrictHostKeyChecking=accept-new csebackup@168.107.16.249 list   # 목록이 나와야 한다
docker exec csereal_ops ssh -i /secrets/backup_offsite csebackup@168.107.16.249 id      # "허용하지 않는 명령" 이어야 한다
docker exec csereal_ops /opt/ops/backup-offsite.sh
```

더 조이려면 `from="<prod 가 나가는 IP>"` 를 `restrict` 앞에 붙인다. 학내망이 NAT 일 수 있으니
staging `/var/log/auth.log` 의 `Accepted publickey for csebackup from …` 에서 실제 IP 를 본 뒤에 넣는다.

## 업로드 파일 백업

DB 덤프에는 파일 이름만 있고 내용(`~/app/files`·`~/app/cse-files`, 2026-12 정리 뒤 약 14GB)은 따로 사본이 필요하다
(보안점검 ⑥-1 "업로드 파일 백업 적용 예정"). 2026-12 에 **staging 호스트 + restic** 으로 정했다.

```
prod  ~/app/files·~/app/cse-files (읽기 전용 마운트)
        │ csereal_ops: uploads-backup.sh  (restic, 비밀번호 /secrets/uploads_restic.pass)
        │   restic -o rclone.program=uploads-ssh.sh → ssh(전용 키 /secrets/backup_uploads)
        └──> staging 168.107.16.249  csebackup 계정      authorized_keys: restrict,command=…
               └─ /usr/local/bin/csereal-uploads-receive (= uploads-receive.sh)
                    └─ rclone serve restic --stdio --append-only ~csebackup/uploads-from-prod
```

- **restic**: 내용 단위로 나눠 중복을 없애고 암호화해 올린다. 업로드는 늘 새 이름으로 추가만 되니 첫 백업 뒤로는 하루 몇 MB 다.
  매일 스냅샷이 남아 그날 상태로 되돌릴 수 있다.
- **받는 쪽엔 암호문만.** 저장소 비밀번호는 prod 와 비밀번호 관리자에만 있다. DB 사본의 age 와 달리 restic 은 대칭키라
  prod 가 털리면 사본도 읽히지만, 그때는 원본이 이미 털린 것이다.
- **지우지 못한다.** 키가 `command=` 로 rclone 의 restic 서버(`--append-only`)에만 묶여 있어, 이 키로는 셸도 못 얻고
  스냅샷·데이터를 지우거나 덮어쓰지 못한다(잠금 파일만 지울 수 있다). DB 사본과 키를 나눈 것도 명령이 달라서다.
- **정리(forget·prune)는 하지 않는다.** 저장소가 거의 늘지 않고, 받는 쪽에서 정리하려면 거기 비밀번호를 둬야 한다.
  디스크가 차면 사람이 비밀번호를 들고 받는 쪽에서 `restic forget --prune` 한다.
- 약점은 DB 사본과 같다: staging 앱과 같은 기계·디스크다. 디스크는 `csereal_uploads_backup_repo_bytes` 로 본다.

rest-server 를 띄우지 않은 이유: 포트를 하나 더 열고 데몬을 관리해야 한다. ssh 강제 명령 + `rclone serve restic --stdio` 는
지금 DB 사본과 같은 계정·같은 방식으로 append-only 를 얻는다.

### 처음 설치 (사람이, 한 번)

순서대로. 받는 쪽을 먼저 만들어야 그 사이 경보가 울리지 않는다.

```bash
# 1) staging (ssh ubuntu@168.107.16.249)
sudo apt-get install -y rclone
sudo install -o root -g root -m 755 ~/build/cse.snu.ac.kr/infra/ops/uploads-receive.sh /usr/local/bin/csereal-uploads-receive

# 2) prod: 전용 키와 저장소 비밀번호
ssh-keygen -t ed25519 -N '' -C csereal-uploads -f ~/secrets/backup_uploads
openssl rand -base64 32 > ~/secrets/uploads_restic.pass && chmod 600 ~/secrets/uploads_restic.pass
#    비밀번호를 비밀번호 관리자에 옮겨 둔다. 잃으면 백업 전부를 못 푼다.

# 3) staging: 2) 의 공개키(cat ~/secrets/backup_uploads.pub)를 csebackup 에 한 줄 더한다
echo 'restrict,command="/usr/local/bin/csereal-uploads-receive" ssh-ed25519 AAAA…(prod 공개키) csereal-uploads' |
    sudo tee -a ~csebackup/.ssh/authorized_keys >/dev/null

# 4) prod: ops 를 다시 빌드하고 저장소를 만든 뒤 첫 백업(14GB, 수십 분)
docker compose -f compose.ops.yml up -d --build
docker exec csereal_ops sh -c 'RESTIC_PASSWORD_FILE=/secrets/uploads_restic.pass restic -o rclone.program=/opt/ops/uploads-ssh.sh -r rclone:uploads init'
docker exec csereal_ops /opt/ops/uploads-backup.sh
```

저장소는 스크립트가 만들지 않는다. 비밀번호가 어긋났을 때 새 저장소를 조용히 만들어 버리지 않게.

### 복구

```bash
# prod 의 ops 컨테이너에서(살아 있으면). 특정 파일만:
docker exec csereal_ops sh -c 'export RESTIC_PASSWORD_FILE=/secrets/uploads_restic.pass;
  restic -o rclone.program=/opt/ops/uploads-ssh.sh -r rclone:uploads snapshots'
docker exec csereal_ops sh -c '… restore latest --target /tmp/r --include "/uploads/files/<이름>"'
```

prod 를 잃었으면 새 호스트에 같은 키·비밀번호(비밀번호 관리자)를 두고 같은 명령으로 `restore latest --target <앱 폴더>`.
**복원해 보기 전까지는 백업이 있다고 말하지 않는다** — 설치 뒤 파일 하나를 꺼내 원본과 비교한다.
