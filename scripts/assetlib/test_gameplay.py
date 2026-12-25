"""Gameplay contracts using synthetic tables and a temporary loopback library."""
import base64
import http.client
import json
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory
import threading
import unittest
from unittest.mock import Mock, patch

from . import catalog, explorer, gameplay, pack, tracks


def driver(name='RACER',role=0):
    return dict(name=name,planet='EARTH',role=role,bonus=[2,12,8,1],
                portrait=base64.b64encode(bytes(2080)).decode('ascii'),voice='')


def synthetic_tables():
    """Populate only the rows read by defaults(). Distinct prices expose slot swaps."""
    data = bytearray(0x96725)
    def price(offset, thousands):
        data[offset:offset+4] = bytes.fromhex(f'{thousands*1000:08d}')[::-1]

    data[0x9294:0x9297] = bytes([0,24,48])
    for i,model in enumerate([2,2,3,3,4,4, 3,3,4,4,0,0, 4,4,0,0,1,1]):
        data[0x929c+i] = model
        price(0x92ae+4*i, [102,123,17,19,65][model])
    for i in range(20):
        price(0x9b96+4*i, 31+i)
    data[0xaf18:0xaf20] = bytes([5,3,4,2,1,0,1,0])
    for i,words in enumerate(('02000030','01000010','00000050')):
        offset = 0xfeb8+28*i
        data[offset:offset+4] = bytes.fromhex(words)
    for i,start in enumerate((32,136,160,2,28)):
        data[0x966f8+i*5:0x966fd+i*5] = bytes(range(start,start+5))
    data[0xabed:0xac09] = bytes(i%4 for i in range(28))
    data[0xaf0c:0xaf18] = bytes(range(1,13))
    data[0x96711:0x96725] = bytes([0,1,2,3])*5
    data[0x213a:0x213e] = bytes([3,6,9,12])
    return bytes(data)


class Settings(unittest.TestCase):
    def setUp(self):
        self.values = gameplay.defaults(synthetic_tables())

    def test_cartridge_to_native_settings(self):
        values = self.values
        self.assertEqual(values['prize.1'],23000)
        self.assertEqual(values['points.multi.5'],1200)
        payload = gameplay.encode(dict(reversed(values.items())))
        self.assertEqual(len(payload),152)
        self.assertEqual(list(payload[:10]),[20,23,11,5,0,102,123,17,19,65])
        self.assertEqual(list(payload[10:22]),[31,32,33,37,38,39,34,35,36,40,41,42])
        self.assertEqual(list(payload[22:30]),[48,46,47,45,44,43,50,49])
        self.assertEqual(list(payload[30:35]),[32,136,160,2,28])
        self.assertEqual(list(payload[55:59]),[0,3,2,1])
        self.assertEqual(payload[55+13*4:55+14*4],payload[59:63])
        self.assertEqual(list(payload[115:128]),[*range(1,13),0])
        self.assertEqual(list(payload[128:]),[0,1,2,3]*5+[3,6,9,12])
        self.assertEqual(gameplay.parse(b'\xef\xbb\xbf'+gameplay.serialize(values)),values)

    def test_reject_bad_values_and_unplayable_starts(self):
        for field,bad in [('startingCash',16000),('startingCash',21500),('prize.4',100000),
                          ('difficulty',True),('difficulty',2.0),('difficulty',4),
                          ('car.0.topSpeed',49),('price.engine.1',0),('price.nitro','5000'),
                          ('driver.14.jump',17),('points.solo.0',3300),('points.multi.5',550),
                          ('upgrade.health.1',2),('upgrade.topSpeed.0',1),('extra',1)]:
            with self.subTest(field=field,bad=bad), self.assertRaises(ValueError):
                gameplay.encode({**self.values,field:bad})
        self.assertEqual(gameplay.encode(dict(self.values,startingCash=17000))[0],17)
        # The Air Blade can be the only car within budget on Chem VI.
        air_blade = {**self.values, 'startingCash':10000, 'car.4.price':10000}
        self.assertEqual(gameplay.encode(air_blade)[0],10)
        del self.values['prize.3']
        with self.assertRaises(ValueError):
            gameplay.encode(self.values)

    def test_original_settings_file_does_not_add_a_pack_entry(self):
        # An older library has no settings asset. The CLI still reads the virtual file.
        data = synthetic_tables()
        manifest = dict(cartridge=catalog.digest(data),items=[])
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            catalog.write(folder/gameplay.PATH,self.values)
            self.assertEqual(pack.compile_pack(data,manifest,folder,resources={}),
                             (struct.pack('<8sI',b'RNRPACK1',0),[]))

    def test_invalid_driver_assets_names_and_roles(self):
        def b64(raw):
            return base64.b64encode(raw).decode('ascii')
        d = driver('PILOT',1)
        for patch in (dict(name='A'*16),dict(name='LOWERcase'),dict(name=' '),dict(name='///'),
                      dict(planet='~'),dict(planet='P'*11),dict(planet=1),dict(name='LEAD '),
                      dict(role=True),dict(role=9),dict(role=-1),dict(bonus=[1,1,1,4]),
                      dict(ability=True),dict(ability=0),dict(ability=3),dict(ability='1'),
                      dict(bonus=[1,None,1,1]),dict(bonus=[2,1,1]),dict(bonus=[4,24,17,3]),
                      dict(voice=b64(bytes(9))),dict(voice=b64(bytes([3])+bytes(8))),
                      dict(voice=b64(bytes([1])+bytes(8))*2),dict(voice=b64(bytes(8))),
                      dict(voice=b64(bytes(4095)+bytes([1])+bytes(8))),dict(raw=''),
                      dict(hd=''),dict(hd=None),dict(hd=b64(bytes(8191))),dict(hd=b64(bytes(8193))),
                      dict(hd=b64(bytes(8192))[:-2]+'B='),dict(hd=b64(bytes(8192)),other=1),
                      dict(portrait='bad!'),dict(portrait=b64(bytes(2079))),dict(portrait=None)):
            with self.subTest(patch=list(patch)), self.assertRaises(ValueError):
                gameplay.encode_drivers([{**d,**patch}])
        for invalid in (None,{},[{}],[d,driver('SECOND',1)],[d,driver('PILOT',2)],
                        [driver('P'+str(i)) for i in range(10)],
                        [d,dict(driver('SECOND',1),ability=1)]):
            with self.assertRaises(ValueError):
                gameplay.encode_drivers(invalid)


class GameplayExplorer(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.mods = Path(tmp.name)/'mods'
        self.active = self.mods/pack.ACTIVE.name
        self.settings = self.mods/'overrides'/gameplay.PATH
        data = synthetic_tables()
        self.original = gameplay.defaults(data)
        self.edited = {**self.original,'startingCash':75000,'driver.14.jump':16}
        self.track = bytes(0x4c0)+bytes([255])*16+bytes([1,2,4,0])
        item = dict(id='track-01',name='Track 1',path='tracks/01/layout.json',editable=True)
        manifest = dict(cartridge=catalog.digest(data),coverage={},items=[item])
        with patch.object(explorer,'sources',return_value=({0x97:self.track},[])):
            server = explorer.create(data,manifest,0,Path(tmp.name)/'assets',self.mods)
        self.address = server.server_address
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever,kwargs=dict(poll_interval=.01))
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        self.headers = {}
        self.view = self.request('/gameplay')
        self.headers = {'Origin':f'http://127.0.0.1:{server.server_port}',
                        'X-Asset-Token':self.view['token']}
        self.revision = self.view['revision']

    def request(self, path, body=None, expected=200, **headers):
        if body is not None and not isinstance(body,bytes):
            body = gameplay.serialize(body)
        client = http.client.HTTPConnection(*self.address,timeout=5)
        try:
            client.request('GET' if body is None else 'POST',path,body,{**self.headers,**headers})
            response = client.getresponse()
            data = json.loads(response.read())
            self.assertEqual(response.status,expected,data.get('error'))
            if expected != 200:
                self.assertIn('error',data)
            return data
        finally:
            client.close()

    def test_read_and_apply_original(self):
        self.assertEqual(self.view['values'],self.original)
        self.assertEqual(self.revision,catalog.digest(gameplay.encode(self.original)))
        self.assertEqual(self.view['bounds']['prize.4'],[0,99000,1000])
        self.assertEqual(self.view['availability'][2],self.view['planets'][:2])
        self.assertEqual(set(self.view['presets']),{'Original','Family'})
        self.assertEqual(self.view['presets']['Original'],self.original)
        self.assertEqual(self.view['presets']['Family'],{
            **self.original,'startingCash':50000,'prize.1':15000,'prize.2':10000,
            'prize.3':7000,'prize.4':4000})
        body = dict(values=self.original,revision=self.revision)
        self.request('/gameplay/apply',body,403,**{'X-Asset-Token':'wrong'})
        self.request('/gameplay/apply',body,403,Origin='https://example.org')
        for invalid in (b'{',[],{},dict(body,values={'difficulty':2})):
            self.request('/gameplay/apply',invalid,400)
        self.assertFalse(self.active.exists())
        self.assertEqual(self.request('/gameplay/apply',body)['revision'],self.revision)
        self.assertEqual(self.active.read_bytes(),struct.pack('<8sI',b'RNRPACK1',0))
        self.assertFalse(self.settings.exists())
        self.assertFalse(self.request('/catalog')['gameplay'])

    def test_combined_pack_stale_writes_and_restore(self):
        self.request('/replace/track-01',dict(tracks._layout(self.track),laps=7))
        track = struct.pack('<IIIB',4,1,1,7)
        values = self.edited
        revision = self.request('/gameplay/apply',dict(values=values,revision=self.revision))['revision']
        self.assertEqual(revision,catalog.digest(gameplay.encode(values)))
        self.assertNotEqual(revision,self.revision)
        combined = (struct.pack('<8sI',b'RNRPACK1',2)+track+
                    struct.pack('<III',5,1,152)+gameplay.encode(values))
        self.assertEqual(self.active.read_bytes(),combined)
        self.assertTrue(self.request('/catalog')['gameplay'])
        self.request('/gameplay/apply',dict(values=self.original,revision=self.revision),400)
        self.request('/gameplay/apply',dict(values=dict(values,difficulty=99),revision=revision),400)
        web = Mock()
        with patch.dict(sys.modules,web=web):
            self.request('/play',b'',400,**{'X-Gameplay-Revision':self.revision})
        web.open_game.assert_not_called()
        self.assertEqual(self.request('/gameplay')['values'],values)
        self.assertEqual(gameplay.parse(self.settings.read_bytes()),values)
        self.assertEqual(self.active.read_bytes(),combined)
        self.request('/gameplay/apply',dict(values=self.original,revision=revision))
        self.assertFalse(self.settings.exists())
        self.assertEqual(self.active.read_bytes(),struct.pack('<8sI',b'RNRPACK1',1)+track)

    def test_presets_are_separate_and_protected(self):
        save,delete = '/gameplay/save','/gameplay/delete'
        values = self.edited
        saved = {'Race night':values}
        self.assertEqual(self.request(save,dict(name='  Race night ',values=values))['saved'],saved)
        for name in ('ORIGINAL',' FaMiLy ','race NIGHT','',None,'!!','x'*41,'a\nb'):
            with self.subTest(name=name):
                self.request(save,dict(name=name,values=values),400)
        self.request(save,dict(name='Invalid',values={'extra':1}),400)
        self.request(delete,dict(name='Original',values=self.original),400)
        self.request(delete,dict(name='Race night',values=self.original),400)
        self.assertEqual(self.request('/gameplay')['saved'],saved)
        self.assertEqual(self.request(delete,dict(name='Race night',values=values))['saved'],{})
        self.assertEqual(self.request('/gameplay')['revision'],self.revision)
        self.assertFalse(self.settings.exists())
        self.assertFalse(self.active.exists())

    def test_saved_family_preset_is_separate_from_builtin(self):
        path = self.mods/'presets.json'
        saved = {'Family':self.edited,'Family Team':dict(values=self.view['presets']['Family'],
                                                       drivers=[driver()])}
        catalog.write(path,saved)
        self.request('/gameplay/save',dict(name='Family',values=self.original),400)
        result = self.request('/gameplay')
        self.assertEqual(result['presets'],self.view['presets'])
        self.assertEqual(result['saved'],saved)
        self.assertEqual(result['drivers'],[])
        self.assertEqual(gameplay.parse(path.read_bytes()),saved)
        self.request('/gameplay/delete',dict(name='Family',values=self.edited))
        self.assertEqual(self.request('/gameplay')['presets'],self.view['presets'])
        self.assertEqual(gameplay.parse(path.read_bytes()),{'Family Team':saved['Family Team']})

    def test_character_only_pack_presets_and_conflicts(self):
        voice = bytes(4086)+bytes([1])+bytes(8)
        recording = base64.b64encode(voice).decode('ascii')
        roster = [dict(driver(f'DRIVER {i}',i),voice=recording) for i in range(1,7)]
        payload = dict(values=self.original,drivers=roster)
        apply = '/gameplay/apply'
        revision = self.request(apply,dict(payload,revision=self.revision))['revision']
        self.assertNotEqual(revision,self.revision)
        self.assertEqual(self.request('/gameplay')['drivers'],roster)
        self.assertEqual(gameplay.parse(self.settings.read_bytes()),payload)
        expected = struct.pack('<8sI',b'RNRPACK1',6)
        for i in range(1,7):
            body = f'DRIVER {i}       EARTH     '.encode('ascii')+bytes([i,2,12,8,1])+bytes(2080)+voice
            expected += struct.pack('<III',6,i+14,len(body))+body
        self.assertEqual(self.active.read_bytes(),expected)
        self.request(apply,dict(values=self.original,revision=self.revision),400)
        self.request(apply,dict(values=self.original,drivers=[driver(),driver()],revision=revision),400)
        self.assertEqual(self.active.read_bytes(),expected)
        preset = dict(name='Team',**payload)
        self.assertEqual(self.request('/gameplay/save',preset)['saved'],{'Team':payload})
        self.request('/gameplay/delete',dict(preset,drivers=roster[:-1]),400)
        self.assertEqual(self.request('/gameplay')['saved'],{'Team':payload})
        self.assertEqual(self.request('/gameplay/delete',preset)['saved'],{})
        combined = dict(values=self.edited,drivers=[driver()],revision=revision)
        revision = self.request(apply,combined)['revision']
        expected = (struct.pack('<8sI',b'RNRPACK1',2)+struct.pack('<III',5,1,152)+gameplay.encode(self.edited)
                    +struct.pack('<III',6,15,2110)+gameplay.encode_drivers([driver()])[0])
        self.assertEqual(self.active.read_bytes(),expected)
        self.assertEqual(self.request(apply,dict(values=self.original,revision=revision))['revision'],self.revision)
        self.assertFalse(self.settings.exists())
        self.assertEqual(self.active.read_bytes(),struct.pack('<8sI',b'RNRPACK1',0))

    def test_optional_hd_layer_with_and_without_recording(self):
        hd = bytes(range(256))*32
        voice = bytes([0x81])+bytes(8)
        roster = [driver('ONE'),dict(driver('TWO',8),hd=base64.b64encode(hd).decode()),
                  dict(driver('THREE',1),hd=base64.b64encode(hd).decode(),voice=base64.b64encode(voice).decode())]
        def apply(revision):
            body = dict(values=self.original,drivers=roster,revision=revision)
            return self.request('/gameplay/apply',body)['revision']
        revision = apply(self.revision)
        data = self.active.read_bytes()
        self.assertEqual(data[:12],struct.pack('<8sI',b'RNRPACK1',3))
        pos = 12
        for id,flags,tail in ((15,0,b''),(16,0x88,hd),(17,0x81,voice+hd)):
            end = pos+12+2110+len(tail)
            self.assertEqual(data[pos:pos+12],struct.pack('<III',6,id,2110+len(tail)))
            self.assertEqual(data[pos+12+25],flags)
            self.assertEqual(data[pos+12+2110:end],tail)
            pos = end
        self.assertEqual(len(data),pos)
        roster[1]['hd'] = base64.b64encode(hd[::-1]).decode()
        self.assertNotEqual(apply(revision),revision)
        self.assertEqual(self.request('/gameplay')['drivers'],roster)

    def test_nine_hd_drivers_fit_a_preset(self):
        hd = base64.b64encode(bytes([255])*8192).decode()
        voice = base64.b64encode(bytes(4086)+bytes([1])+bytes(8)).decode()
        roster = [dict(driver(f'BOSS {i}',i%9),hd=hd,voice=voice,ability=i%2+1) for i in range(1,10)]
        self.assertEqual([data[25] for data in gameplay.encode_drivers(roster)],
                         [0xa1,0x92,0xa3,0x94,0xa5,0x96,0xa7,0x98,0xa0])
        preset = dict(values=self.original,drivers=roster)
        body = dict(name='All nine',**preset)
        self.assertGreater(len(gameplay.serialize(body)),128*1024)
        self.assertLess(len(gameplay.serialize(body)),gameplay.PRESET_LIMIT)
        self.assertEqual(self.request('/gameplay/save',body)['saved'],{'All nine':preset})
        self.assertEqual(self.request('/gameplay')['saved'],{'All nine':preset})

    def test_failed_pack_publish_keeps_previous_settings(self):
        apply = '/gameplay/apply'
        revision = self.request(apply,dict(values=self.edited,revision=self.revision))['revision']
        before = self.active.read_bytes()
        def fail_publish(path,data):
            if path == self.active:
                raise OSError('Pack unavailable')
            pack.atomic(path,data)
        with patch.object(explorer,'atomic',side_effect=fail_publish):
            self.request(apply,dict(values=self.original,revision=revision),400)
        self.assertEqual(self.active.read_bytes(),before)
        self.assertEqual(self.request('/gameplay')['revision'],revision)
        self.assertEqual(gameplay.parse(self.settings.read_bytes()),self.edited)

    def test_full_or_malformed_preset_library(self):
        path = self.mods/'presets.json'
        full = {str(i):self.original for i in range(100)}
        catalog.write(path,full)
        self.request('/gameplay/save',dict(name='Overflow',values=self.original),400)
        self.assertEqual(gameplay.parse(path.read_bytes()),full)
        path.write_bytes(b'broken')
        self.request('/gameplay',expected=503)
        self.request('/gameplay/save',dict(name='New',values=self.original),400)
        self.assertEqual(path.read_bytes(),b'broken')
