"""Loopback-only library. Serve catalog entries by ID, never a user-provided path."""
import json
import re
import secrets
import threading
import webbrowser
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from . import gameplay, graphics_pack
from .catalog import ROOT, digest, sources
from .graphics import dealer, MODELS, PLANETS
from .pack import ACTIVE, LIBRARY, LIMIT, MODS, atomic, compile_pack, safe

UI = Path(__file__).parent/'explorer'
STATIC = {'/':UI/'index.html', '/app.css':UI/'app.css', '/app.js':UI/'app.js'}
STATIC['/editor'] = UI/'editor.html'
STATIC['/graphics'] = UI/'graphics.html'
STATIC['/display.js'] = ROOT/'web/display.js'
STATIC['/decal-art.js'] = ROOT/'web/decal-art.js'
STATIC['/race-effects.js'] = ROOT/'web/race-effects.js'
STATIC['/dynamite.js'] = ROOT/'web/dynamite.js'
STATIC['/vehicle-detail.js'] = ROOT/'web/vehicle-detail.js'
STATIC['/crash-art.js'] = ROOT/'web/crash-art.js'
STATIC['/surface-art.js'] = ROOT/'web/surface-art.js'
STATIC['/landmark-art.js'] = ROOT/'web/landmark-art.js'
for name in ('creator.js','creator.css','characters.js'):
    STATIC['/'+name] = ROOT/'web'/name
for name in ('common.js','editor.css','editor.js','graphics.js','graphics.css','track-art.js',
             'paint-art.js','paint-art.css'):
    STATIC['/'+name] = UI/name
for name in ('title','regular','bold'):
    STATIC[f'/{name}.woff2'] = ROOT/f'web/assets/{name}.woff2'


def create(rom, manifest, port, library=LIBRARY, mods=MODS, graphics_root=None):
    items = {a['id']:a for a in manifest['items']}
    if manifest['cartridge']!=digest(rom):
        raise ValueError('Library from a different cartridge')
    overrides = mods/'overrides'
    active = mods/ACTIVE.name
    resources,_ = sources(rom)
    token = secrets.token_hex(24)
    lock = threading.Lock()
    previous = {}
    index = library/'manifest.json'
    stamp = index.stat().st_mtime_ns if index.is_file() else None
    settings = safe(overrides,gameplay.PATH)
    preset_file = safe(mods,'presets.json')
    graphics = None

    def graphics_view():
        nonlocal graphics
        if graphics is None:
            graphics = graphics_pack.GraphicsPack(library,manifest,resources,graphics_root)
        return graphics

    def read_settings(path, fallback, limit=LIMIT):
        if not path.is_file():
            return fallback
        if path.stat().st_size>limit:
            raise ValueError(f'{path.name} exceeds {limit//1048576} MiB.')
        return gameplay.parse(path.read_bytes())

    def current(original):
        values = read_settings(settings,original)
        return values,digest(gameplay.revision_bytes(values))

    def saved_presets():
        # Up to 100 local presets, including eight portraits and recordings apiece.
        saved = read_settings(preset_file,{},100*gameplay.PRESET_LIMIT)
        if not isinstance(saved,dict) or len(saved)>100:
            raise ValueError('Invalid preset library.')
        for name,values in saved.items():
            gameplay.preset_name(name)
            gameplay.settings(*gameplay.unpack_settings(values))
        return saved

    def gameplay_view():
        original = gameplay.defaults(rom)
        active,revision = current(original)
        values,drivers = gameplay.unpack_settings(active)
        _,stock = dealer(rom)
        return dict(token=token,values=values,drivers=drivers,revision=revision,bounds=gameplay.BOUNDS,
                    presets=gameplay.presets(original),saved=saved_presets(),
                    planets=PLANETS,availability=[[p for p in PLANETS if car in stock[p]] for car in MODELS])

    def gameplay_post(route,body):
        if not isinstance(body,dict):
            raise ValueError('Missing gameplay data.')
        original = gameplay.defaults(rom)
        values = gameplay.settings(body.get('values'),body.get('drivers',[]))
        if route=='/gameplay/apply':
            if current(original)[1]!=body.get('revision'):
                raise ValueError('Gameplay changed in another window. Reload before applying your settings.')
            update(gameplay.ITEM,gameplay.serialize(values) if values!=original else None)
            return dict(revision=current(original)[1])
        saved = saved_presets()
        name = gameplay.preset_name(body.get('name'))
        if route=='/gameplay/save':
            if any(key.casefold()==name.casefold() for key in (*gameplay.presets(original),*saved)):
                raise ValueError('This preset name is already in use.')
            if len(saved)>=100:
                raise ValueError('Remove an old preset before creating another.')
            saved[name] = values
        else:
            if name not in saved or saved[name]!=values:
                raise ValueError('Preset changed. Reload before deleting it.')
            del saved[name]
        atomic(preset_file,gameplay.serialize(saved))
        return dict(saved=saved)

    def refresh():
        nonlocal manifest, stamp, items, graphics
        if stamp is None or stamp == index.stat().st_mtime_ns:
            return
        revised = index.stat().st_mtime_ns
        next_manifest = json.loads(index.read_text(encoding='utf-8'))
        if next_manifest.get('cartridge') != digest(rom) or next_manifest.get('version') != 1:
            raise ValueError('Refresh the library with the current cartridge.')
        items = {a['id']:a for a in next_manifest['items']}
        manifest = next_manifest
        graphics = None
        stamp = revised
        previous.clear()

    def status():
        available = {p.relative_to(overrides).as_posix() for p in overrides.rglob('*') if p.is_file()}
        return [id for id,item in items.items() if item.get('editable') and item['path'] in available]

    def update(item, data):
        path = safe(overrides,item['path'])
        with TemporaryDirectory(dir=mods) as tmp:
            candidate = None
            if data is not None:
                candidate = Path(tmp)/path.name
                candidate.write_bytes(data)
            pack, changed = compile_pack(rom,manifest,overrides,(item['id'],candidate),resources)
            if item['id'] not in changed:
                data = None
            if path.is_file():
                if path.stat().st_size>LIMIT:
                    raise ValueError('Move the oversized file out of overrides first.')
                previous[item['id']] = path.read_bytes()
            else:
                previous[item['id']] = None
            if data is None:
                path.unlink(missing_ok=True)
            else:
                atomic(path,data)
            try:
                atomic(active,pack)
            except OSError:
                old = previous[item['id']]
                if old is None:
                    path.unlink(missing_ok=True)
                else:
                    atomic(path,old)
                raise
            return changed

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def valid(self, post=False):
            addr = '127.0.0.1:'+str(self.server.server_port)
            origin = 'http://'+addr
            return (self.headers.get_all('Host') == [addr]
                    and self.headers.get('Origin',None) in ((origin,) if post else (None,origin))
                    and (self.path in ('/','/editor','/graphics') and not post or self.headers.get('Sec-Fetch-Site') in (None,'same-origin','none'))
                    and not any(k.lower().startswith(('forwarded','x-forwarded','cf-','via','x-real-ip')) for k in self.headers)
                    and (not post or self.headers.get('X-Asset-Token') == token))

        def send(self, data, mime, code=200, name=None):
            self.send_response(code)
            self.send_header('Content-Length',str(len(data)))
            self.send_header('Content-Type',mime)
            self.send_header('Cross-Origin-Resource-Policy','same-origin')
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('X-Frame-Options','DENY')
            self.send_header('Cache-Control','no-store')
            self.send_header('Referrer-Policy','no-referrer')
            self.send_header('Content-Security-Policy',
                "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'")
            if name:
                self.send_header('Content-Disposition',f'attachment; filename="{name}"')
            self.end_headers()
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass

        def reply(self, obj, code=200):
            self.send(json.dumps(obj).encode(), 'application/json',code)

        def do_GET(self):
            if not self.valid():
                return self.reply({'error':'Local access only'},403)
            path = urlsplit(self.path).path
            if path in ('/catalog','/gameplay','/graphics/catalog','/graphics/tracks'):
                try:
                    with lock:
                        refresh()
                        if path=='/gameplay':
                            view = gameplay_view()
                        elif path=='/graphics/catalog':
                            pack = graphics_view()
                            view = dict(token=token,items=list(pack.items.values()),**pack.status())
                        elif path=='/graphics/tracks':
                            view = graphics_pack.track_previews(items)
                        else:
                            view = dict(items=manifest['items'],coverage=manifest['coverage'],
                                        token=token, modified=status(),gameplay=settings.is_file())
                except (OSError,ValueError) as exc:
                    return self.reply({'error':str(exc)},503)
                return self.reply(view)
            match = re.fullmatch(r'/graphics/('+graphics_pack.ID+r')/([a-z0-9]+)',path)
            if match:
                try:
                    with lock:
                        refresh()
                        data = graphics_view().preview(match[1],match[2])
                except (OSError,ValueError,KeyError):
                    return self.reply({'error':'Graphics preview unavailable.'},404)
                name = f'{match[1]}-{match[2]}.png' if urlsplit(self.path).query=='download=1' else None
                return self.send(data,'image/png',name=name)
            if path in STATIC:
                file = STATIC[path]
                mime = {'.js':'text/javascript','.css':'text/css','.html':'text/html','.woff2':'font/woff2'}[file.suffix]
                return self.send(file.read_bytes(),mime)
            match = re.fullmatch(r'/file/([\w.-]+)/(\w+)',path)
            if not match or match[1] not in items:
                return self.reply({'error':'No such asset'},404)
            id, mode = match[1],match[2]
            item = items[id]
            name = item['path']
            root = library
            export = False
            if mode in ('edit','downloadEdit') and item.get('editable'):
                root = overrides
                export = mode=='downloadEdit'
            elif mode=='download':
                export = True
            elif mode in ('preview','downloadPreview'):
                name = item.get('preview') or name
                export = mode=='downloadPreview'
            elif mode=='animation' and item.get('animation'):
                name = item['animation']
            elif re.fullmatch(r'(paint|extra|image)\d{1,3}',mode):
                group = 'paints' if mode.startswith('paint') else 'attachments'
                index = int(re.search(r'\d+',mode)[0])
                if index >= len(item.get(group,[])):
                    return self.reply({'error':'No such variant'},404)
                name = item[group][index]
                if mode.startswith('image') and not name.endswith('.png'):
                    return self.reply({'error':'No such image'},404)
                export = mode.startswith('extra')
            else:
                return self.reply({'error':'No such view'},404)
            try:
                file = safe(root,name)
                if root==library and name not in manifest['files']:
                    raise ValueError('Not in library')
                data = file.read_bytes()
            except (OSError,ValueError):
                return self.reply({'error':'Asset missing. Refresh the library.'},404)
            mime = {'.png':'image/png','.wav':'audio/wav','.json':'application/json',
                    '.txt':'text/plain; charset=utf-8'}.get(file.suffix,'application/octet-stream')
            self.send(data,mime,name=id+'-'+file.name if export else None)

        def do_POST(self):
            if not self.valid(True):
                self.reply({'error':'This action is only available inside the local explorer.'},403)
                # On Windows closing a socket with unread bytes can reset
                # the connection before the client sees the rejection.
                try:
                    length = int(self.headers.get('Content-Length',0))
                    if 0<length<=gameplay.PRESET_LIMIT and not self.headers.get('Transfer-Encoding'):
                        self.connection.settimeout(.5)
                        self.rfile.read(length)
                except (OSError,ValueError):
                    pass
                return
            if self.headers.get('Transfer-Encoding') or len(self.headers.get_all('Content-Length',[]))!=1:
                return self.reply({'error':'Missing length'},400)
            try:
                size = int(self.headers['Content-Length'])
                graphic = re.fullmatch(r'/graphics/(replace|paint|mask|unmask|restore|undo|review|unreview)/('+
                                       graphics_pack.ID+r')',self.path)
                limit = graphics_pack.LIMIT if graphic and graphic[1] in ('replace','paint','mask') else LIMIT
                if self.path.startswith('/gameplay/') and size>gameplay.PRESET_LIMIT:
                    raise ValueError(f'Gameplay presets must be at most {gameplay.PRESET_LIMIT//1024} KiB.')
                if not 0<=size<=limit:
                    raise ValueError(f'File must be at most {limit//1048576} MiB.')
                data = self.rfile.read(size)
                if len(data)!=size:
                    raise ValueError('Incomplete upload')
                with lock:
                    refresh()
                    if graphic:
                        try:
                            result = graphics_view().change(graphic[1],graphic[2],data,
                                                            self.headers.get('X-Graphics-Revision'))
                        except KeyError:
                            return self.reply({'error':'Unknown graphics asset.'},404)
                        except OSError:
                            return self.reply({'error':'Could not update the private graphics pack.'},400)
                        return self.reply(result)
                    if self.path in ('/gameplay/apply','/gameplay/save','/gameplay/delete'):
                        return self.reply(gameplay_post(self.path,gameplay.parse(data)))
                    if self.path=='/play' and not size:
                        hd = self.headers.get('X-Graphics-Revision')
                        if hd is not None and graphics_view().status()['revision']!=hd:
                            raise ValueError('Graphics changed in another window. Reload before playing.')
                        if self.headers.get('X-Gameplay-Revision') is not None:
                            if current(gameplay.defaults(rom))[1]!=self.headers['X-Gameplay-Revision']:
                                raise ValueError('Gameplay changed in another window. Reload before playing.')
                        from web import open_game
                        pack,changed = compile_pack(rom,manifest,overrides,resources=resources)
                        atomic(active,pack)
                        url = open_game(8080,mods=True,launch=False)
                        if hd is not None:
                            url += '&graphics=remastered'
                        return self.reply(dict(url=url,changed=changed))
                    match = re.fullmatch(r'/(replace|restore|undo)/([\w.-]+)',self.path)
                    if not match or not items.get(match[2],{}).get('editable'):
                        return self.reply({'error':'No editable asset.'},404)
                    op,id = match[1],match[2]
                    if op=='undo' and id not in previous:
                        raise ValueError('No previous revision in this session')
                    if (op=='replace') != bool(size):
                        raise ValueError('Expected a nonempty replacement only for Replace.')
                    if not size:
                        data = previous.get(id) if op=='undo' else None
                    changed = update(items[id],data)
                    return self.reply(dict(changed=changed,modified=status()))
            except (ValueError,OSError,SystemExit) as exc:
                return self.reply({'error':str(exc)},400)

    mods.mkdir(parents=True, exist_ok=True)
    return ThreadingHTTPServer(('127.0.0.1',port),Handler)


def serve(rom, manifest, port, launch):
    if not 0<=port<=65535:
        raise ValueError('Invalid explorer port')
    if launch and port:
        client = HTTPConnection('127.0.0.1',port,timeout=2)
        try:
            client.request('GET','/')
            response = client.getresponse()
            page = STATIC['/'].read_bytes()
            if response.status == 200 and response.read(len(page)+1) == page:
                webbrowser.open(f'http://127.0.0.1:{port}/')
                return
        except (OSError,HTTPException):
            pass
        finally:
            client.close()
    with create(rom,manifest,port) as server:
        url = f'http://127.0.0.1:{server.server_port}/'
        print(f'Asset Explorer  {url}\nPress Ctrl+C to stop.',flush=True)
        if launch:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
