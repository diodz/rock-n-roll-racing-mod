"""Gameplay settings v1 and the optional, independently encoded character roster."""
import base64
import json
import re
from .graphics import BONUS_IDS, MODELS, PLANETS, dealer, vehicle_stats
from .inventory import _price

PATH = 'gameplay/settings.json'
ITEM = dict(id='gameplay-settings', path=PATH, name='Gameplay settings', editable=True)
VEHICLE = ('topSpeed','acceleration','tireGrip','cornering','jump')
BONUS = ('topSpeed','acceleration','jump','cornering')
PARTS = ('engine','tires','armor','suspension')
EQUIPMENT = ('bearClaw','plasma','slipsauce','missile','beam','scatterpack','nitro','jets')
EFFECTS = (*VEHICLE,'health')
EFFECT_TABLES = (0x96711,0x96715,0x96719,0x9671d,0x96721,0x213a)
LENGTHS = (8,10,12,14,14,14)
SIZE = 152
PRESET_LIMIT = 192*1024


def fields():
    """Field order is the kind 5, ID 1 payload ABI. Dollars and points use display units in JSON."""
    yield 'startingCash',1000,250000,1000
    for i in range(4):
        yield f'prize.{i+1}',0,99000,1000
    for i in range(5):
        yield f'car.{i}.price',1000,250000,1000
    for part in PARTS:
        for i in range(1,4):
            yield f'price.{part}.{i}',1000,250000,1000
    for item in EQUIPMENT:
        yield f'price.{item}',1000,250000,1000
    for i in range(5):
        for name,(lo,hi) in zip(VEHICLE,((28,48),(96,208),(128,232),(2,8),(16,64))):
            yield f'car.{i}.{name}',lo,hi,1
    for i in range(15):
        for name,hi in zip(BONUS,(4,24,16,3)):
            yield f'driver.{i}.{name}',0,hi,1
    for group in ('solo','multi'):
        for i,n in enumerate(LENGTHS):
            yield f'points.{group}.{i}',100,400*n,100
    yield 'difficulty',0,3,1
    for stat,hi in zip(EFFECTS,(6,20,14,3,12,12)):
        for level in range(4):
            health = stat=='health'
            yield f'upgrade.{stat}.{level}',int(health),hi if health or level else 0,1


BOUNDS = {name:(lo,hi,unit) for name,lo,hi,unit in fields()}


def defaults(rom):
    """Reconstruct the unmodified table from the validated USA cartridge."""
    prices,_ = dealer(rom)
    values = {'startingCash':20000, 'difficulty':0, 'prize.4':0}
    for i in range(3):
        offset = 0xfeb8 + i*28
        # Race money uses two little-endian BCD words, most significant word first.
        values[f'prize.{i+1}'] = int((rom[offset:offset+2][::-1]+rom[offset+2:offset+4][::-1]).hex())
    for i,model in enumerate(MODELS):
        values[f'car.{i}.price'] = prices[model]
        stats = vehicle_stats(rom,i)
        for key in VEHICLE:
            values[f'car.{i}.{key}'] = stats['tireStat0ED7' if key=='tireGrip' else key]
    for part,pos in zip(PARTS,(0x9b96,0x9bae,0x9ba2,0x9bba)):
        for level in range(1,4):
            values[f'price.{part}.{level}'] = _price(rom,pos+4*(level-1))
    for i,name in enumerate(EQUIPMENT):
        slot = rom[0xaf18+i] + (6 if i>=6 else 0)
        values[f'price.{name}'] = _price(rom,0x9bc6+4*slot)
    for i,base in enumerate(BONUS_IDS):
        for j,stat in enumerate(BONUS):
            values[f'driver.{i}.{stat}'] = rom[0xabed+j*7+base]
    for i in range(len(PLANETS)):
        values[f'points.solo.{i}'] = 100*rom[0xaf0c+i]
        values[f'points.multi.{i}'] = 100*rom[0xaf12+i]
    for stat,pos in zip(EFFECTS,EFFECT_TABLES):
        for level in range(4):
            values[f'upgrade.{stat}.{level}'] = rom[pos+level]
    return {key:values[key] for key in BOUNDS}


def encode(values):
    if not isinstance(values,dict) or values.keys() != BOUNDS.keys():
        raise ValueError('The gameplay preset must contain exactly the settings from this version.')
    result = bytearray()
    for key,(lo,hi,unit) in BOUNDS.items():
        value = values[key]
        if type(value) is not int or not lo<=value<=hi or value%unit:
            raise ValueError(f'{key} must be between {lo:,} and {hi:,} in steps of {unit:,}.')
        result.append(value//unit)
    if values['startingCash'] < min(values[f'car.{i}.price'] for i in (2,3,4)):
        raise ValueError('Starting cash must cover at least one car on Chem VI.')
    for stat in EFFECTS:
        row = [values[f'upgrade.{stat}.{i}'] for i in range(4)]
        if row != sorted(row):
            raise ValueError(f'Higher upgrades cannot lower {stat}. Check the upgrade levels.')
    if len(result)!=SIZE:
        raise ValueError('Unsupported gameplay settings version')
    return bytes(result)


def _character_text(value, width):
    if (not isinstance(value,str) or not 1<=len(value)<=width or value!=value.strip()
            or not re.fullmatch(r"[A-Z0-9 .'-]+",value) or not re.search('[A-Z0-9]',value)):
        raise ValueError(f'Use 1–{width} uppercase characters including a letter or number.')
    return value.ljust(width).encode('ascii')


def _character_bytes(value, limit):
    if not isinstance(value,str) or len(value)>4*((limit+2)//3):
        raise ValueError('Invalid character asset size.')
    data = base64.b64decode(value,validate=True)
    if len(data)>limit or base64.b64encode(data).decode('ascii')!=value:
        raise ValueError('Invalid character asset encoding.')
    return data


def encode_drivers(drivers):
    """Pack kind 6, IDs 15–22. Match the browser's fixed header and bounded BRR samples."""
    if not isinstance(drivers,list) or len(drivers)>8:
        raise ValueError('Choose up to eight custom drivers.')
    names, roles, result = set(), set(), []
    for d in drivers:
        if not isinstance(d,dict) or d.keys()-{'hd','ability'}!={'name','planet','role','bonus','portrait','voice'}:
            raise ValueError('Invalid driver fields.')
        name = _character_text(d['name'],15)
        planet = _character_text(d['planet'],10)
        role, bonus = d['role'], d['bonus']
        if name in names:
            raise ValueError('Give each custom driver a different name.')
        names.add(name)
        if type(role) is not int or not 0<=role<=8 or role and role in roles:
            raise ValueError('Assign each boss or rival role to only one driver.')
        roles.add(role)
        if 'ability' in d:
            if type(d['ability']) is not int or d['ability'] not in (1,2):
                raise ValueError('Choose a valid driver ability.')
            role |= d['ability'] << 4
        if (not isinstance(bonus,list) or len(bonus)!=4 or
                any(type(v) is not int or not 0<=v<=hi for v,hi in zip(bonus,(4,24,16,3)))):
            raise ValueError('Invalid driver bonuses.')
        portrait = _character_bytes(d['portrait'],2080)
        voice = _character_bytes(d['voice'],4095)
        if len(portrait)!=2080:
            raise ValueError('Expected a complete 64 × 64 driver portrait and palette.')
        if len(voice)%9 or any(voice[i]&3 != (i+9==len(voice)) for i in range(0,len(voice),9)):
            raise ValueError('Invalid driver voice recording.')
        # Optional 128 × 128 linear 4bpp layer, left pixel in the high
        # nibble. It shares the 64 × 64 palette and always follows the clip.
        hd = b''
        if 'hd' in d:
            hd = _character_bytes(d['hd'],8192)
            if len(hd)!=8192:
                raise ValueError('Expected a complete 128 × 128 driver portrait.')
            role |= 0x80
        result.append(name+planet+bytes([role,*bonus])+portrait+voice+hd)
    return result


def settings(values, drivers):
    """Retain the original flat file format for scalar-only edits."""
    encode(values)
    encode_drivers(drivers)
    return dict(values=values,drivers=drivers) if drivers else values


def unpack_settings(obj):
    if isinstance(obj,dict) and obj.keys()=={'values','drivers'}:
        return obj['values'], obj['drivers']
    return obj, []


def revision_bytes(obj):
    values, drivers = unpack_settings(obj)
    # Length delimiters distinguish a voice extension from the following driver.
    return encode(values)+b''.join(len(d).to_bytes(2,'little')+d for d in encode_drivers(drivers))


def parse(data):
    try:
        return json.loads(data.decode('utf-8-sig'))
    except (UnicodeError,ValueError,RecursionError) as exc:
        raise ValueError('Expected a valid gameplay JSON file.') from exc


def serialize(data):
    return (json.dumps(data,ensure_ascii=False,indent=2,allow_nan=False)+'\n').encode('utf-8')


def presets(original):
    family = {**original,'startingCash':50000,'prize.1':15000,'prize.2':10000,
              'prize.3':7000,'prize.4':4000}
    return {'Original':original, 'Family night':family}


def preset_name(name):
    if (not isinstance(name,str) or not 1<=len(name.strip())<=40 or not name.isprintable()
            or not any(c.isalnum() for c in name)):
        raise ValueError('Choose a preset name with 1–40 characters and at least one letter or number.')
    return name.strip()
