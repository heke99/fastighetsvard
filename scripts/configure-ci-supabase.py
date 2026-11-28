"""Give each CI job its own Supabase containers and host ports."""

import os
from contextlib import ExitStack
from pathlib import Path
import re
import socket
import tomllib

config_path = Path("supabase/config.toml")
config = config_path.read_text()
project_id = "faddebo-ci-{GITHUB_RUN_ID}-{GITHUB_RUN_ATTEMPT}-{GITHUB_JOB}".format_map(os.environ)
config, replacements = re.subn(r'^project_id = "[^"]+"$', f'project_id = "{project_id}"', config, flags=re.M)
if replacements != 1:
    raise RuntimeError("Expected one Supabase project_id")

port_settings = {
    "api": ("port",),
    "db": ("port", "shadow_port"),
    "studio": ("port",),
    "local_smtp": ("port",),
    "edge_runtime": ("inspector_port",),
}
allocated = {}
with ExitStack() as sockets:
    for section, keys in port_settings.items():
        section_pattern = rf"(?ms)^\[{section}\]\n(.*?)(?=^\[|\Z)"
        match = re.search(section_pattern, config)
        body = match[1] if match else ""
        for key in keys:
            listener = sockets.enter_context(socket.socket())
            listener.bind(("0.0.0.0", 0))
            port = listener.getsockname()[1]
            allocated[section, key] = port
            body, count = re.subn(rf"(?m)^{key} = \d+$", f"{key} = {port}", body)
            if count == 0:
                body = f"{key} = {port}\n{body}"
        if match:
            config = config[:match.start(1)] + body + config[match.end(1):]
        else:
            config = f"{config.rstrip()}\n\n[{section}]\n{body}"
    app_port = None
    if os.environ["GITHUB_JOB"] == "e2e":
        listener = sockets.enter_context(socket.socket())
        listener.bind(("0.0.0.0", 0))
        app_port = listener.getsockname()[1]

tomllib.loads(config)
config_path.write_text(config)
with Path(os.environ["GITHUB_ENV"]).open("a") as exported:
    exported.write(f"SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:{allocated['db', 'port']}/postgres\n")
    if app_port is not None:
        exported.write(f"FADDEBO_CI_APP_PORT={app_port}\n")
        exported.write(f"APP_URL=http://127.0.0.1:{app_port}\n")
        exported.write(f"E2E_BASE_URL=http://127.0.0.1:{app_port}\n")
