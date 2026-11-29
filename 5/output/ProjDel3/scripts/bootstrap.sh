#!/bin/sh
# 一键准备 Research Lab Manager (Deliverable 3) 的运行环境。
#
#   sh scripts/bootstrap.sh            # 建环境 + 初始化演示 schema + 自检
#   sh scripts/bootstrap.sh --check    # 只自检，不安装、不初始化
#   LAB_SCHEMA=other sh scripts/bootstrap.sh
#
# 幂等：可反复执行。已存在的 schema 一律不覆盖、不清空（app.py --init 本身也会拒绝）。
set -eu

cd "$(dirname "$0")/.."
ROOT=$(pwd)
SCHEMA=${LAB_SCHEMA:-research_lab_del3}
DSN=${LAB_DSN:-dbname=postgres}
export LAB_DSN="$DSN"
export PYTHONUTF8=${PYTHONUTF8:-1}
CHECK_ONLY=0
if [ "${1:-}" = "--check" ]; then CHECK_ONLY=1; fi

step() { printf '\n==> %s\n' "$1"; }
die()  { printf '\n错误：%s\n' "$1" >&2; exit 1; }

# ---------------------------------------------------------------- Python 环境
# .venv 可能因跨机器复制而残留失效的解释器绝对路径，也可能依赖不完整。
# 这种情况必须以 --clear 重建，不能在损坏目录上就地补装，否则每次启动都会
# 重复失败。uv 优先（本机托管 CPython 3.13 与 requirements.lock 的验证环境
# 一致），没有 uv 时逐个试 python3 -m venv。
VENV_PY="$ROOT/.venv/bin/python"
case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*) VENV_PY="$ROOT/.venv/Scripts/python.exe" ;;
esac

python_works() {
    if [ -x "$VENV_PY" ]; then
        "$VENV_PY" -c 'import sys, psycopg; sys.exit(0 if sys.version_info >= (3,10) else 1)' >/dev/null 2>&1
        return $?
    fi
    return 1
}

install_deps() {
    if command -v uv >/dev/null 2>&1; then
        uv pip install --python "$VENV_PY" -r requirements.txt
    else
        "$VENV_PY" -m pip install --quiet --upgrade pip
        "$VENV_PY" -m pip install --quiet -r requirements.txt
    fi
}

if python_works; then
    step "复用已存在的 .venv（$("$VENV_PY" -V 2>&1)）"
elif [ "$CHECK_ONLY" = 1 ]; then
    die ".venv 不可用（解释器路径失效或依赖缺失）；运行 sh start.sh 或 sh scripts/bootstrap.sh 重建，再执行 --check"
else
    step "重建 Python 虚拟环境（现有 .venv 不可用）"
    CREATED=0
    if command -v uv >/dev/null 2>&1 && uv venv --python 3.13 --clear "$ROOT/.venv" >/dev/null; then
        printf '使用 uv 重建 .venv（CPython 3.13）\n'
        CREATED=1
    else
        BASE_PY=""
        for candidate in python3.13 python3.12 python3.11 python3.10 python3 python /usr/bin/python3; do
            if ! command -v "$candidate" >/dev/null 2>&1; then continue; fi
            if ! "$candidate" -c 'import sys; sys.exit(0 if sys.version_info >= (3,10) else 1)' >/dev/null 2>&1; then continue; fi
            if "$candidate" -m venv --clear "$ROOT/.venv" >/dev/null 2>&1; then BASE_PY=$candidate; break; fi
        done
        if [ -n "$BASE_PY" ]; then
            printf '使用 %s 重建 .venv\n' "$BASE_PY"
            CREATED=1
        fi
    fi
    if [ "$CREATED" != 1 ]; then
        die "找不到可用的 Python 3.10+，也无法用 uv 创建环境；请安装 Python 3.10+ 或 uv：https://docs.astral.sh/uv/"
    fi
    install_deps
    if ! python_works; then die "依赖安装后仍无法 import psycopg"; fi
fi

# ---------------------------------------------------------------- PostgreSQL
step "检查 PostgreSQL"
pg_version() {
    "$VENV_PY" -c 'from research_lab.db import connect
with connect() as conn:
    print(conn.execute("SHOW server_version").fetchone()["server_version"])'
}

if ! version=$(pg_version 2>/dev/null); then
    if [ "$CHECK_ONLY" = 1 ]; then die "PostgreSQL 未在监听；先启动服务再自检"; fi
    if command -v brew >/dev/null 2>&1 && brew services list 2>/dev/null | grep -q postgresql; then
        printf '启动 PostgreSQL 服务\n'
        brew services start postgresql@18 >/dev/null 2>&1 || brew services start postgresql@17 >/dev/null
    else
        die "无法连接 PostgreSQL；请启动 PostgreSQL 14+ 并配置 LAB_DSN，或使用 Docker 启动"
    fi
    tries=0
    until version=$(pg_version 2>/dev/null); do
        tries=$((tries + 1))
        if [ "$tries" -gt 60 ]; then die "PostgreSQL 启动超时"; fi
        sleep 1
    done
fi
printf 'PostgreSQL 就绪：%s\n' "$version"

# -------------------------------------------------------------------- schema
step "检查 schema $SCHEMA"
if ! printf '%s' "$SCHEMA" | grep -Eq '^[a-z][a-z0-9_]{0,62}$'; then
    die "非法 schema 名称：$SCHEMA"
fi
if ! EXISTS=$("$VENV_PY" -c 'import sys
from research_lab.db import connect
with connect(schema=sys.argv[1]) as conn:
    print(int(conn.execute("SELECT 1 FROM pg_namespace WHERE nspname=%s", (sys.argv[1],)).fetchone() is not None))' "$SCHEMA"); then
    die "无法检查 schema $SCHEMA 是否存在"
fi
if [ "$EXISTS" = "1" ]; then
    "$VENV_PY" -c 'from research_lab.db import connect, check_ready
with connect() as conn:
    check_ready(conn)'
    printf 'schema 已存在，按设计不覆盖、不重新导入\n'
elif [ "$CHECK_ONLY" = 1 ]; then
    die "schema $SCHEMA 不存在；去掉 --check 重新运行以初始化"
else
    "$VENV_PY" app.py --schema "$SCHEMA" --init
fi

# ---------------------------------------------------------------------- 自检
step "自检：单元测试 + 十项只读报表"
"$VENV_PY" -m unittest discover -s tests || die "单元测试失败"
"$VENV_PY" app.py --schema "$SCHEMA" --demo > /dev/null || die "只读演示失败"

cat <<DONE

环境就绪。接下来：
  cd $ROOT
  sh start.sh menu      # 中文交互菜单
  sh start.sh demo      # 只看十项报表
DONE
