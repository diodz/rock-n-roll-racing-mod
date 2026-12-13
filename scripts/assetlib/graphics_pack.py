"""Private HD artwork. Originals stay in the extracted library. A single
atomic manifest selects immutable, content-addressed PNGs and the previous
revision of each item. Only active objects are visible to the game server.
"""
from collections import Counter, defaultdict
from io import BytesIO
import json
from pathlib import Path
import re
import struct
import zlib

from PIL import Image, ImageChops

from .catalog import digest
from .graphics import colors, decode
from .pack import atomic, safe

SCALES = (2, 4, 6)
LIMIT = 40 * 1024 * 1024
INDEX_LIMIT = 12 * 1024 * 1024
ID = r'[a-z0-9][a-z0-9-]{0,63}'
DECALS = ('Slip', 'Damage', 'Cash', 'Equipment refill', 'Repair')
PNG = b'\x89PNG\r\n\x1a\n'


def _png(image):
    out = BytesIO()
    image.save(out, format='PNG')
    return out.getvalue()


def _image(data, size):
    """Accept only single images and reject inflated dimensions before decode."""
    w,h = size
    try:
        if (not data.startswith(PNG) or len(data)<33 or len(data)>LIMIT or
                data[12:16]!=b'IHDR' or data[24]>8 or not data.endswith(b'\0\0\0\0IEND\xaeB\x60\x82')):
            raise ValueError
        if struct.unpack_from('>II',data,16)!=size:
            raise ValueError
        # Pillow ignores bytes after IEND and permits APNG with one frame.
        pos = len(PNG)
        while pos<len(data)-12:
            length,kind = struct.unpack_from('>I4s',data,pos)
            if kind in (b'acTL',b'fcTL',b'fdAT',b'IEND') or (kind==b'IHDR' and pos!=len(PNG)):
                raise ValueError
            pos += length+12
        if pos!=len(data)-12:
            raise ValueError
        with Image.open(BytesIO(data), formats=['PNG']) as image:
            image.verify()
        with Image.open(BytesIO(data), formats=['PNG']) as image:
            if image.size!=size or image.is_animated or image.mode not in ('1','L','LA','P','RGB','RGBA'):
                raise ValueError
            # Decode and re-encode without embedded profiles, comments or private metadata.
            return Image.frombytes('RGBA', size, image.convert('RGBA').tobytes())
    except (OSError, ValueError, SyntaxError, IndexError, OverflowError, struct.error,
            zlib.error, Image.DecompressionBombError) as exc:
        raise ValueError(f'Expected one {w} × {h} PNG with up to 8 bits per channel.') from exc


def _mask(alpha):
    result = Image.new('RGBA',alpha.size,'white')
    result.putalpha(alpha)
    return result


def _serialized(value):
    return json.dumps(value,sort_keys=True,separators=(',',':'),allow_nan=False).encode()


def _sha(value):
    return isinstance(value,str) and re.fullmatch('[0-9a-f]{64}',value)


def _size(item, scale=1):
    return item['width']*scale, item['height']*scale


def track_previews(items):
    """Expose only the extracted, resolved tile planes and images by catalog ID."""
    tracks = []
    for key,item in items.items():
        if item.get('category')!='tracks' or not item.get('preview','').endswith('/map.png'):
            continue
        modes = {}
        for i,name in enumerate(item.get('attachments',[])):
            if Path(name).name in ('back.tiles','front.tiles','terrain.png','foreground.png'):
                modes[Path(name).stem] = f'/file/{key}/'+('image' if name.endswith('.png') else 'extra')+str(i)
        if len(modes)==4:
            planet = item['details']['planet']
            tracks.append(dict(id=key,name=item['name'],planet=planet,
                               tiles=items[f'planet-{planet}']['details']['tiles'],**modes))
    return tracks


class GraphicsPack:
    def __init__(self, library, manifest, resources, directory=None):
        self.library = Path(library)
        self.root = Path(directory) if directory else self.library.parent/'graphics'
        self.cartridge = manifest['cartridge']
        self.items = {}
        self.files = {}
        self.terrain = {}
        self._previews = None
        for asset in manifest['items']:
            key = asset['id']
            if asset['path'].endswith('.png'):
                w,h = _size(asset)
                if (not re.fullmatch(ID,key) or key in self.items or
                        any(type(n)!=int or not 1<=n<=512 for n in (w,h)) or
                        manifest['files'].get(asset['path'])!=asset['sha256']):
                    raise ValueError('Refresh the original graphics library.')
                self.files[key] = asset['path']
                self.items[key] = dict(id=key,name=asset['name'],category=asset['category'],
                    width=w,height=h,source=asset['sha256'],mask=asset['category'] in ('frames','vehicles'),
                    details=asset.get('details',{}),related=asset.get('related',[]))
            elif asset.get('category')=='planets':
                self._planet(asset,resources)

    def _planet(self, asset, resources):
        planet = asset['details']['planet']
        source = asset['source']
        tiles, groups, palette, decals = (resources[source[k]] for k in ('tiles','tileGroups','palette','decals'))
        if (not 0<=planet<6 or len(tiles)%32 or len(tiles)>1014*32 or len(palette)!=256 or
                len(decals)!=320 or len(groups)%8):
            raise ValueError('Invalid planet tiles.')
        # The same unflipped tile can occur in several palette banks. Preview
        # the most common one in the planet's original 4-cell strips.
        banks = defaultdict(Counter)
        for cell, in struct.iter_unpack('<H',groups):
            banks[cell & 1023][(cell>>10)&7] += 1
        for offset, data in ((0,tiles),(1014,decals)):
            for j in range(len(data)//32):
                number = offset+j
                bank = banks[number].most_common(1)[0][0] if banks[number] else 0
                raw = data[j*32:j*32+32]
                pal = palette[bank*32:bank*32+32]
                key = f'terrain-{planet}-{number}'
                label = f'{DECALS[j//2]} · {"right" if j%2 else "left"}' if offset else 'Tile'
                self.terrain[key] = raw,pal
                self.items[key] = dict(id=key,name=f"{asset['name']} · {label} {number}",
                    category='decals' if offset else 'terrain',width=8,height=8,
                    source=digest(raw+pal),mask=False,related=[asset['id']],
                    details=dict(planet=planet,tile=number,palette=bank))

    def _original(self, key):
        if key in self.terrain:
            raw,pal = self.terrain[key]
            return decode(raw,4,1,colors(pal))
        path = safe(self.library,self.files[key])
        data = path.read_bytes()
        if digest(data)!=self.items[key]['source']:
            raise ValueError('Original image changed. Refresh the graphics library.')
        with Image.open(BytesIO(data), formats=['PNG']) as original:
            if original.size!=_size(self.items[key]):
                raise ValueError('Invalid reference image dimensions.')
            return original.copy()

    def _path(self, name):
        path = self.root/name
        if self.root.resolve()!=self.root.absolute() or path.resolve()!=path.absolute():
            raise ValueError('Graphics files must be in the private graphics folder.')
        return path

    def _object(self, sha):
        if not _sha(sha):
            raise ValueError('Invalid graphics hash.')
        return self._path(f'objects/{sha}.png')

    def _read(self, sha):
        file = self._object(sha)
        if not file.is_file() or file.stat().st_size>LIMIT:
            raise ValueError('Missing or oversized graphics image.')
        data = file.read_bytes()
        if digest(data)!=sha:
            raise ValueError('Graphics image checksum failed.')
        return data

    def _publish(self, data):
        if len(data)>LIMIT:
            raise ValueError('Image exceeds the 40 MiB graphics limit.')
        sha = digest(data)
        destination = self._object(sha)
        if not destination.exists() or destination.stat().st_size!=len(data) or digest(destination.read_bytes())!=sha:
            atomic(destination,data)
        return sha

    def _store(self, image):
        hashes = {}
        for scale in SCALES:
            size = image.width*scale//6, image.height*scale//6
            data = _png(image if scale==6 else image.resize(size,Image.Resampling.LANCZOS))
            hashes[str(scale)] = self._publish(data)
        return hashes

    def _validate(self, key, entry, files=False):
        item = self.items.get(key)
        if (not item or not isinstance(entry,dict) or
                set(entry)-{'width','height','category','original','source','images','masks','reviewed'} or
                entry.get('category')!=item['category'] or not _sha(entry.get('original')) or
                any(type(entry.get(n))!=int or entry[n]!=item[n] for n in ('width','height')) or
                entry.get('source')!=item['source'] or type(entry.get('reviewed'))!=bool or
                ('masks' in entry and not item['mask'])):
            raise ValueError('Invalid graphics entry or changed reference image.')
        if files:
            _image(self._read(entry['original']),_size(item))
        for group in ['images']+(['masks'] if 'masks' in entry else []):
            values = entry.get(group)
            if (not isinstance(values,dict) or set(values)!={'2','4','6'} or
                    not all(_sha(v) for v in values.values())):
                raise ValueError('Missing graphics scales or invalid hash.')
            if files:
                for scale,sha in values.items():
                    _image(self._read(sha),_size(item,int(scale)))

    def _load(self, files=False):
        path = self._path('manifest.json')
        if not path.exists():
            state = dict(version=1,cartridge=self.cartridge,entries={},previous={})
            return state,digest(_serialized(state))
        try:
            if path.stat().st_size>INDEX_LIMIT:
                raise ValueError
            state = json.loads(path.read_bytes())
            revision = state.pop('revision')
            if (set(state)!={'version','cartridge','entries','previous'} or state['version']!=1 or
                    state['cartridge']!=self.cartridge or digest(_serialized(state))!=revision or
                    not isinstance(state['entries'],dict) or not isinstance(state['previous'],dict)):
                raise ValueError
        except (ValueError,TypeError,AttributeError,KeyError,RecursionError) as exc:
            raise ValueError('Invalid graphics manifest or cartridge mismatch.') from exc
        for key,value in state['entries'].items():
            self._validate(key,value,files)
        for key,value in state['previous'].items():
            if key not in self.items:
                raise ValueError('Unknown graphics backup.')
            if value is not None:
                self._validate(key,value,files)
        return state,revision

    def status(self, verify=False):
        state,revision = self._load(files=verify)
        return dict(version=1,revision=revision,entries=state['entries'],undo=list(state['previous']))

    def preview(self, key, mode):
        item = self.items.get(key)
        if not item:
            raise KeyError(key)
        if mode in ('original','template','paint'):
            image = self._original(key)
            if mode=='paint':
                if not item['mask'] or image.mode!='P':
                    raise KeyError(key)
                lo,hi = (16,31) if item['category']=='vehicles' else (1,5)
                alpha = Image.frombytes('L',image.size,bytes(255 if lo<=v<=hi else 0 for v in image.tobytes()))
                image = _mask(alpha)
            return _png(image if mode=='original' else
                        image.convert('RGBA').resize(_size(item,6),Image.Resampling.NEAREST))
        if not re.fullmatch('(mask)?[246]',mode):
            raise KeyError(key)
        # One course may show hundreds of replacements at once. Parse the
        # manifest once for that batch. Every PNG is still checked by hash.
        info = self._path('manifest.json').stat()
        stamp = info.st_ino,info.st_mtime_ns,info.st_ctime_ns,info.st_size
        if not self._previews or self._previews[0]!=stamp:
            self._previews = stamp,self.status()['entries']
        entry = self._previews[1][key]
        return self._read(entry['masks' if mode.startswith('mask') else 'images'][mode[-1]])

    def change(self, op, key, data, expected):
        item = self.items.get(key)
        if not item:
            raise KeyError(key)
        state,revision = self._load()
        if expected!=revision:
            raise ValueError('Graphics changed in another window. Reload before making changes.')
        entries,previous = state['entries'],state['previous']
        old = entries.get(key)
        if (op in ('replace','paint','mask'))!=bool(data):
            raise ValueError('Upload one PNG only for a replacement or paint mask.')
        if op=='undo':
            if key not in previous:
                raise ValueError('No previous revision of this image.')
            new = previous[key]
            if new is not None:
                self._validate(key,new,files=True)
        elif op in ('replace','paint'):
            image = _image(data,_size(item,6))
            original = self._publish(self.preview(key,'original'))
            new = dict(width=item['width'],height=item['height'],source=item['source'],
                       category=item['category'],original=original,
                       reviewed=False,images=self._store(image))
            if op=='paint' and old and 'masks' in old:
                new['masks'] = old['masks']
        elif not old:
            raise ValueError('Import the 6× master image first.')
        elif op=='restore':
            new = None
        elif op in ('review','unreview'):
            if op=='review':
                self._validate(key,old,files=True)
            new = dict(old,reviewed=op=='review')
        elif op=='unmask' and 'masks' in old:
            new = dict(old,reviewed=False)
            del new['masks']
        elif op=='mask' and item['mask']:
            image = _image(data,_size(item,6))
            alpha = ImageChops.multiply(image.convert('L'),image.getchannel('A'))
            new = dict(old,reviewed=False,masks=self._store(_mask(alpha)))
        else:
            raise ValueError('This graphics action does not apply to the selected item.')
        if new==old:
            return self.status()
        previous[key] = old
        if new is None:
            entries.pop(key)
        else:
            entries[key] = new
        revision = digest(_serialized(state))
        payload = _serialized(dict(state,revision=revision))
        if len(payload)>INDEX_LIMIT:
            raise ValueError('The graphics manifest is full.')
        atomic(self._path('manifest.json'),payload)
        self._previews = None
        return dict(version=1,revision=revision,entries=entries,undo=list(previous))
