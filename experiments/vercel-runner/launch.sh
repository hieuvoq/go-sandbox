set -euo pipefail
# In the guest VM, keep management processes in a leaf before enabling v2 controllers.
cg=/sys/fs/cgroup
mkdir -p "$cg/management"
for attempt in {1..4}; do
    mapfile -t tasks < "$cg/cgroup.procs"
    for pid in "${tasks[@]}"; do
        echo "$pid" > "$cg/management/cgroup.procs" || true
    done
    if echo '+cpu +pids +memory' > "$cg/cgroup.subtree_control"; then break; fi
done
grep -qw memory "$cg/cgroup.subtree_control"
exec bash /opt/runner/docker.sh "$1"
