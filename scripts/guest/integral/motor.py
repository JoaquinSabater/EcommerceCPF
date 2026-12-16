"""MySQL únicamente temporal mediante socket, sin TCP, para el ensayo de tienda."""
from pathlib import Path
import os,sys,shutil,subprocess,time,re
qa=Path(__file__).resolve().parent
root=Path(sys.argv[1]).resolve(strict=True)
if root.parent!=qa or not re.fullmatch(r'prueba-[0-9a-zA-Z_-]+',root.name) or root!=Path.cwd() or root.stat().st_mode&0o077:
    sys.exit("Directorio de ensayo incorrecto")
os.umask(0o077)
mysql=Path(os.environ['MYSQL_TEST_HOME']).resolve(strict=True)
binary=mysql/'bin/mysqld'
if not binary.is_file() or not shutil.which('node'):
    sys.exit("Falta el motor MySQL local o Node")
data=root/'data'
data.mkdir(mode=0o700)
args=[str(binary),'--no-defaults',f'--basedir={mysql}',f'--datadir={data}',f'--tmpdir={root}','--socket=ensayo.sock',
      f'--pid-file={root}/motor.pid','--mysqlx=OFF','--skip-networking','--skip-log-bin','--secure-file-priv=NULL',
      '--skip-name-resolve','--performance-schema=OFF','--innodb-buffer-pool-size=48M','--local-infile=OFF','--event-scheduler=OFF']
log=root/'motor.log'
with log.open('wb') as out:
    init=subprocess.run(args+['--initialize-insecure'],cwd=data,stdout=out,stderr=subprocess.STDOUT,timeout=100)
    if init.returncode:
        sys.exit(f"Error al inicializar el motor aislado ({init.returncode})")
    db=subprocess.Popen(args,cwd=data,stdout=out,stderr=subprocess.STDOUT)
    try:
        for _ in range(500):
            if db.poll() is not None:
                sys.exit('Error de arranque del motor MySQL local')
            if (data/'ensayo.sock').is_socket() and 'ready for connections' in log.read_text(errors='ignore'):
                break
            time.sleep(.1)
        else:sys.exit('No se abrió el socket a tiempo')
        result=subprocess.run(['node',str(qa/'servidor.cjs')],cwd=data,timeout=270 if os.getenv('GUEST_BROWSE_V164')=='1' else 150)
    finally:
        if db.poll() is None:db.terminate()
        try:db.wait(timeout=25)
        except subprocess.TimeoutExpired:
            db.kill();db.wait()
print("MySQL temporal detenido.")
sys.exit(result.returncode)
