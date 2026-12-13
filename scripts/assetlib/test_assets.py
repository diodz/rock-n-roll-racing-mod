"""Offline contracts for catalog, PNGs, packs and the loopback explorer."""
import http.client
import json
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
import threading
import unittest
from unittest.mock import patch

from PIL import Image

from . import catalog, explorer, graphics, pack, tracks


class Codecs(unittest.TestCase):
    def test_lzss(self):
        # Two literals, then a six-byte copy from the beginning of the output.
        resource = b'\x08\x00\x03AB\x00\x30'
        self.assertEqual(catalog.unpack(resource,0,len(resource)),(b'ABABABAB',7))
        self.assertEqual(catalog.unpack(b'\x03\x00\x00\x00\x00',0,5),(bytes(3),5))
        for limit in range(7):
            with self.assertRaises(ValueError):
                catalog.unpack(resource,0,limit)
        with self.assertRaisesRegex(ValueError,'length'):
            catalog.unpack(b'\x07'+resource[1:],0,len(resource))

    def test_preserve_sprite_indices(self):
        with TemporaryDirectory() as folder:
            path = Path(folder)/'image.png'
            pixels = bytes(i % 16 for i in range(64*64))
            data = graphics.encode4(pixels,64,64)
            colors = [(i//2,0,0) for i in range(16)]
            graphics.indexed(pixels,64,64,colors).save(path)
            self.assertEqual(pack.sprite(path,64,data,colors,True),(data,colors))
            self.assertEqual(pack.sprite(path,64,data,colors,False),(data,colors))
            self.assertEqual(graphics.decode(data,4,8,colors).tobytes(),pixels)

    def test_rgba_edit(self):
        with TemporaryDirectory() as folder:
            path = Path(folder)/'image.png'
            raw = bytes([0xff])*2048
            colors = [(0,0,0)]*16
            im = Image.new('RGBA',(64,64),(0,0,0,255))
            im.putpixel((1,2),(239,22,82,255))
            im.save(path)
            result, palette = pack.sprite(path,64,raw,colors,True)
            self.assertEqual(graphics.decode(result,4,8,palette).convert('RGBA').tobytes(),im.tobytes())
            with self.assertRaisesRegex(ValueError,'original|exported'):
                pack.sprite(path,64,raw,colors,False)
            with self.assertRaisesRegex(ValueError,'48'):
                pack.sprite(path,48,raw,colors,False)
            im.putpixel((1,2),(0,0,0,128))
            im.save(path)
            with self.assertRaisesRegex(ValueError,'Partial alpha'):
                pack.sprite(path,64,raw,colors,True)
            for n in range(16):
                im.putpixel((n,2),(n*8,0,0,255))
            im.save(path)
            with self.assertRaisesRegex(ValueError,'15 opaque'):
                pack.sprite(path,64,raw,colors,True)


class LocalLibrary(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.library = self.root/'assets'
        self.mods = self.root/'mods'
        self.rom = bytes(64)
        self.raw = bytes(0x4c0) + bytes([255])*16 + bytes([1,2,4,0])
        self.res = {0x97:self.raw}
        self.layout = tracks._layout(self.raw)
        self.asset = 'tracks/01/layout.json'
        catalog.write(self.library/self.asset,self.layout)
        (self.library/'preview.png').write_bytes(b'preview')
        cat = catalog.Catalog(self.library)
        cat.add('track-01','tracks','Track 1',self.asset,editable=True,preview='preview.png')
        cat.finish(dict(cartridge=catalog.digest(self.rom),coverage={},decodedBytes=0))
        self.manifest = json.loads((self.library/'manifest.json').read_text(encoding='utf-8'))
        self.empty = struct.pack('<8sI',b'RNRPACK1',0)
        self.modified = struct.pack('<8sIIIIB',b'RNRPACK1',1,4,1,1,7)

    def test_pack(self):
        def build():
            return pack.compile_pack(self.rom,self.manifest,self.mods,resources=self.res)
        self.assertEqual(build(),(self.empty,[]))
        catalog.write(self.mods/self.asset,self.layout)
        self.assertEqual(build(),(self.empty,[]))
        catalog.write(self.mods/self.asset,dict(self.layout,laps=7))
        self.assertEqual(build(),(self.modified,['track-01']))
        catalog.write(self.mods/'mystery.json',{})
        with self.assertRaisesRegex(ValueError,'Unsupported override'):
            build()
        with self.assertRaises(ValueError):
            pack.safe(self.mods,'../assets/preview.png')

    def test_explorer(self):
        with patch.object(explorer,'sources',return_value=(self.res,[])):
            server = explorer.create(self.rom,self.manifest,0,self.library,self.mods)
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever,kwargs=dict(poll_interval=.02))
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        def request(path,expected=200,body=None,headers=None):
            client = http.client.HTTPConnection(*server.server_address,timeout=5)
            try:
                client.request('GET' if body is None else 'POST',path,body,headers or {})
                r = client.getresponse()
                data = r.read()
                self.assertEqual(r.status,expected,data[:90])
                return data
            finally:
                client.close()
        record = json.loads(request('/catalog'))
        origin = f'http://127.0.0.1:{server.server_port}'
        headers = {'Origin':origin, 'X-Asset-Token':record['token']}
        request('/catalog',403,headers={'Host':'unrelated.example'})
        request('/catalog',403,headers={'X-Forwarded-Host':'example.org'})
        request('/file/../download',404)
        request('/file/track-01/extra4',404)
        self.assertEqual(request('/file/track-01/preview'),b'preview')
        self.assertEqual(json.loads(request('/file/track-01/download')),self.layout)
        upload = '/replace/track-01'
        request(upload,403,b'{}',{'Origin':origin})
        request(upload,403,b'{}',dict(headers,Origin='https://example.org'))
        body = json.dumps(dict(self.layout,laps=7)).encode()
        changed = json.loads(request(upload,200,body,headers))
        self.assertEqual(changed['modified'],['track-01'])
        active = self.mods/pack.ACTIVE.name
        self.assertEqual(active.read_bytes(),self.modified)
        request(upload,400,b'garbage',headers)
        self.assertEqual(request('/file/track-01/edit'),body)
        self.assertEqual(active.read_bytes(),self.modified)
        request('/restore/track-01',200,b'',headers)
        self.assertEqual(active.read_bytes(),self.empty)
        request('/undo/track-01',200,b'',headers)
        self.assertEqual(active.read_bytes(),self.modified)
        request(upload,200,json.dumps(self.layout).encode(),headers)
        self.assertEqual(active.read_bytes(),self.empty)
        self.assertEqual(json.loads(request('/catalog'))['modified'],[])
        self.assertEqual(json.loads((self.library/self.asset).read_text()),self.layout)
