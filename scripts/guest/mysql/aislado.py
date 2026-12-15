"""Ensayo local de la tienda. Crea un directorio desechable privado por ejecución."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

qa = Path(__file__).resolve().parent
app = qa.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("prueba", type=Path, default=qa / "arranque.cjs", nargs="?")
args = parser.parse_args()
test = args.prueba.resolve(strict=True)
if not test.is_relative_to(app) or test.suffix != ".cjs":
    parser.error("El ensayo debe ser un .cjs de scripts/guest")
if not os.environ.get("MYSQL_TEST_HOME"):
    sys.exit("Indicá en MYSQL_TEST_HOME la distribución MySQL de laboratorio, separada de toda base real.")
mysql = Path(os.environ["MYSQL_TEST_HOME"]).resolve(strict=True)
binary = mysql / "bin" / "mysqld"
node = shutil.which("node")
if not binary.is_file() or not node:
    sys.exit("Se requiere la distribución local de MySQL y Node")
os.umask(0o077)
with tempfile.TemporaryDirectory(prefix="motor-", dir=qa) as tmp:
    root = Path(tmp)
    data = root / "data"
    data.mkdir(mode=0o700)
    # Un nombre relativo evita el límite de longitud del socket en el directorio de proyecto.
    socket = data / "ensayo.sock"
    cfg = [str(binary), "--no-defaults", "--basedir="+str(mysql), "--datadir="+str(data),
           "--tmpdir="+tmp, "--socket="+socket.name, "--pid-file="+str(root/"motor.pid"),
           "--mysqlx=OFF", "--skip-networking", "--skip-log-bin", "--secure-file-priv=NULL",
           "--skip-name-resolve", "--performance-schema=OFF", "--innodb-buffer-pool-size=48M",
           "--local-infile=OFF", "--event-scheduler=OFF"]
    env = {"HOME":tmp, "TMPDIR":tmp, "PATH":os.environ["PATH"],"LANG":"C","TZ":"UTC","NODE_ENV":"test"}
    log = root / "motor.log"

    def error(cause):
        for line in log.read_text(errors="ignore").splitlines()[-14:]:
            if any(t in line for t in ["[ERROR]", "Aligned_atomic", "SIGSEGV"]) and all(k not in line.lower() for k in ("password","credential")):
                print(line.replace(tmp, "<temporal>")[:300], file=sys.stderr)
        sys.exit(cause)

    with log.open("wb") as outfile:
        init = subprocess.run(cfg+["--initialize-insecure"], env=env, cwd=data, stdout=outfile,
                              stderr=subprocess.STDOUT, timeout=100)
        if init.returncode:
            error(f"Falló la inicialización local ({init.returncode})")
        db = subprocess.Popen(cfg, env=env, cwd=data, stdout=outfile, stderr=subprocess.STDOUT)
        try:
            for _ in range(500):
                if db.poll() is not None:
                    error("El motor no arrancó")
                if socket.is_socket() and "ready for connections" in log.read_text(errors="ignore"):
                    break
                time.sleep(.1)
            else:
                error("No se habilitó el socket local")
            print("Instancia local iniciada sin TCP.", flush=True)
            result = subprocess.run([node,str(qa/"banco.cjs"),str(test),str(data)],cwd=data,env=env,timeout=140)
        finally:
            if db.poll() is None:
                db.terminate()
            try:
                db.wait(timeout=25)
            except subprocess.TimeoutExpired:
                db.kill()
                db.wait()
print("Instancia detenida y directorio descartado.")
sys.exit(result.returncode)
