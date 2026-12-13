"""HD pack tests use synthetic images and disposable directories."""
from http.client import HTTPConnection
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import patch

from PIL import Image

from . import catalog, explorer, graphics_pack as hd


class Graphics(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.base = Path(folder.name)
        self.library = self.base/'assets'
        self.library.mkdir()
        self.master = hd._png(Image.new('RGBA',(48,48),(2,27,219,128)))
        self.paint = hd._png(Image.new('RGBA',(48,48),(128,128,128,128)))
        sprite = Image.new('P',(8,8),3)
        sprite.putpalette(bytes(range(48)))
        original = hd._png(sprite)
        (self.library/'frame.png').write_bytes(original)
        self.rom = b'test'
        self.manifest = dict(version=1,cartridge=catalog.digest(self.rom),coverage={},
             files={'frame.png':catalog.digest(original)},items=[
             dict(id='frame-000',name='Frame',path='frame.png',category='frames',
                  width=8,height=8,sha256=catalog.digest(original)),
             dict(id='planet-0',name='Planet',path='planet.json',category='planets',
                  details=dict(planet=0),source=dict(tiles=1,tileGroups=2,palette=3,decals=4))])
        self.resources = {1:bytes(64),2:bytes([0,0,1,8,1,8,1,4]),3:bytes(256),4:bytes(320)}
        self.pack = self.open()
        self.key = 'frame-000'

    def open(self):
        return hd.GraphicsPack(self.library,self.manifest,self.resources)

    def change(self,op,data=b'',key=None):
        return self.pack.change(op,key or self.key,data,self.pack.status()['revision'])

    def test_terrain_and_templates(self):
        items = self.pack.items
        self.assertEqual(len(items),13)
        self.assertEqual(items['terrain-0-1']['details']['palette'],2)
        self.assertEqual(items['terrain-0-1023']['category'],'decals')
        self.assertNotIn('terrain-0-2',items)
        self.assertEqual(hd._image(self.pack.preview(self.key,'paint'),(48,48)).getpixel((0,0)),
                         (255,255,255,255))
        self.assertFalse(self.pack.root.exists())
        for key in items:
            with self.subTest(key=key):
                hd._image(self.pack.preview(key,'original'),(8,8))
                hd._image(self.pack.preview(key,'template'),(48,48))
        self.change('replace',self.master,'terrain-0-1023')
        with self.assertRaises(ValueError):
            self.change('mask',self.paint,'terrain-0-1023')

    def test_track_links_require_all_four_layers(self):
        atlas = dict(category='planets',details=dict(tiles=2))
        track = dict(name='Test',category='tracks',preview='test/map.png',details=dict(planet=0),
                     attachments=['foreground.png','front.tiles','track.json','terrain.png'])
        items = {'track-01':track,'planet-0':atlas}
        self.assertEqual(hd.track_previews(items),[])
        track['attachments'].append('test/back.tiles')
        self.assertEqual(hd.track_previews(items),[
            dict(id='track-01',name='Test',planet=0,tiles=2,back='/file/track-01/extra4',
                 front='/file/track-01/extra1',terrain='/file/track-01/image3',
                 foreground='/file/track-01/image0')])

    def test_previews_follow_external_updates(self):
        self.change('replace',self.master)
        with patch.object(self.pack,'_load',wraps=self.pack._load) as read:
            for mode in ('2','4','6'):
                self.pack.preview(self.key,mode)
            self.assertEqual(read.call_count,1)
        other = self.open()
        other.change('replace',self.key,self.paint,other.status()['revision'])
        self.assertEqual(self.pack.preview(self.key,'6'),self.paint)
        self.change('restore')
        with self.assertRaises(KeyError):
            self.pack.preview(self.key,'6')

    def test_versions_masks_review_restore_and_persistent_undo(self):
        first = self.change('replace',self.master)
        entry = first['entries'][self.key]
        self.assertFalse(entry['reviewed'])
        self.assertEqual(entry['original'],catalog.digest(self.pack.preview(self.key,'original')))
        self.assertTrue(self.change('review')['entries'][self.key]['reviewed'])
        entry = self.change('mask',self.paint)['entries'][self.key]
        self.assertFalse(entry['reviewed'])
        for scale in ('2','4','6'):
            size = (8*int(scale),)*2
            for group,mode in (('images',scale),('masks','mask'+scale)):
                actual = self.pack.preview(self.key,mode)
                self.assertEqual(catalog.digest(actual),entry[group][scale])
                image = hd._image(actual,size)
                if scale=='6':
                    expected = (255,255,255,64) if group=='masks' else (2,27,219,128)
                    self.assertEqual(image.getpixel((10,10)),expected)
        reviewed = self.change('review')
        self.assertEqual(self.change('restore')['entries'],{})
        self.pack = self.open()
        self.assertEqual(self.change('undo')['entries'],reviewed['entries'])
        self.assertFalse(self.change('unreview')['entries'][self.key]['reviewed'])
        self.assertNotIn('masks',self.change('unmask')['entries'][self.key])
        self.change('undo')
        self.change('review')
        touched = self.change('paint',self.paint)['entries'][self.key]
        self.assertFalse(touched['reviewed'])
        self.assertEqual(touched['masks'],entry['masks'])
        self.assertNotEqual(touched['images'],entry['images'])
        self.assertEqual(self.change('replace',self.master)['entries'],first['entries'])
        self.pack.status(verify=True)
        self.assertFalse((self.base/'mods').exists())

    def test_reject_invalid_without_rewriting_active_pack(self):
        first = self.change('replace',self.master)
        animated = BytesIO()
        Image.new('RGB',(48,48),'red').save(animated,'PNG',save_all=True,
            append_images=[Image.new('RGB',(48,48),'green')])
        damaged = bytearray(self.master)
        damaged[-14] ^= 1
        bad = [b'',b'PK\x03\x04',self.master[:-1],self.master+b'x',self.master*2,bytes(damaged),
               animated.getvalue(),hd._png(Image.new('RGB',(48,47))),hd._png(Image.new('I;16',(48,48)))]
        for data in bad:
            with self.subTest(n=len(data)), self.assertRaises(ValueError):
                self.change('replace',data)
        with self.assertRaises(ValueError):
            self.pack.change('restore',self.key,b'','wrong')
        with self.assertRaises(KeyError):
            self.change('replace',self.master,'../frame-000')
        with patch.object(hd,'atomic',side_effect=OSError), self.assertRaises(OSError):
            self.change('restore')
        self.assertEqual(first,self.pack.status(verify=True))
        sha = first['entries'][self.key]['images']['6']
        self.pack._object(sha).write_bytes(self.paint)
        with self.assertRaisesRegex(ValueError,'checksum'):
            self.change('review')
        with self.assertRaisesRegex(ValueError,'checksum'):
            self.pack.preview(self.key,'6')
        self.change('replace',self.master)
        self.pack.status(verify=True)
        (self.pack.root/'manifest.json').write_bytes(b'{}')
        with self.assertRaises(ValueError):
            self.pack.status()

    def test_private_explorer(self):
        with patch.object(explorer,'sources',return_value=(self.resources,[])):
            server = explorer.create(self.rom,self.manifest,0,self.library,self.base/'mods')
        self.addCleanup(server.server_close)
        thread = Thread(target=server.serve_forever,kwargs=dict(poll_interval=.02))
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        headers = {}
        def request(path,body=None,status=200,**extra):
            client = HTTPConnection(*server.server_address,timeout=5)
            try:
                client.request('POST' if body is not None else 'GET',path,body,{**headers,**extra})
                r = client.getresponse()
                data = r.read()
                self.assertEqual(r.status,status,data[:90])
                return data
            finally:
                client.close()
        catalog = json.loads(request('/graphics/catalog'))
        self.assertEqual(len(catalog['items']),13)
        upload = '/graphics/replace/frame-000'
        request(upload,b'',403)
        headers.update({'X-Asset-Token':catalog['token'],'Origin':f'http://127.0.0.1:{server.server_port}',
                        'X-Graphics-Revision':catalog['revision']})
        request(upload,b'',403,Origin='http://localhost')
        request(upload,b'',403,**{'X-Forwarded-Host':'other.test'})
        request('/graphics/replace/unknown',self.master,404)
        request('/graphics/../original',status=404)
        request('/graphics/frame-000/6',status=404)
        request('/graphics/terrain-0-1023/original')
        old = request('/graphics/frame-000/original')
        result = json.loads(request(upload,self.master))
        request(upload,self.master,400) # stale revision
        request('/play',b'',400)
        headers['X-Graphics-Revision'] = result['revision']
        self.assertEqual(request('/graphics/frame-000/6?download=1'),self.master)
        request('/graphics/mask/frame-000',self.paint)
        self.assertEqual(request('/graphics/frame-000/original'),old)
        self.assertFalse((self.base/'mods'/'active.rnrpack').exists())
