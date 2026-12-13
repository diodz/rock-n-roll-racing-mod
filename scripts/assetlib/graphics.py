"""SNES planar images. Index zero is transparent on sprites. Keep identical colors as distinct slots."""
import struct
from math import ceil
from PIL import Image

from .catalog import FRAME_BASE, FRAME_SIZE, span, word, slug, write

HEROES = ['Snake Sanders','Cyberhawk','Ivanzypher','Katarina Lyons','Jake Badlands','Tarquinn',
          'Olaf','Viper Mackay','Grinder X19','Ragewortt','Roadkill Kelly','Butcher Icebone','J.B. Slash','Rip','Shred']
MODELS = ['Battle Trak','Havac','Dirt Devil','Marauder','Air Blade']
PLANETS = ['Chem VI','Drakonis','Bogmire','New Mojave','NHO','Inferno']
BONUSES = ['Acceleration + speed','Acceleration + jump','Jump + speed','Jump + cornering',
           'Acceleration + cornering','Speed + cornering','Acceleration + speed + cornering']


def colors(data):
    def expand(n):
        return n << 3 | n >> 2
    return [tuple(expand((v >> i) & 31) for i in (0,5,10)) for v, in struct.iter_unpack('<H', data)]


def rgbhex(pal):
    return ['#%02x%02x%02x' % c for c in pal]


def indexed(indices, width, height, pal, alpha=True):
    im = Image.frombytes('P', (width,height), bytes(indices))
    im.putpalette(bytes(channel for c in pal for channel in c))
    if alpha:
        im.info['transparency'] = 0
    return im


def decode(data, planes, columns, pal=None, alpha=True):
    count = len(data)//(planes*8)
    height = ceil(count/columns)*8
    width = columns*8
    out = bytearray(width*height)
    for i in range(count):
        for y in range(8):
            start = i*planes*8+y*2
            dest = (i//columns*8+y)*width + i%columns*8
            for p in range(planes):
                b = data[start+p//2*16+p%2]
                for x in range(8):
                    out[dest+x] |= ((b>>(7-x))&1)<<p
    if not pal:
        pal = [(round(255*i/((1<<planes)-1)),)*3 for i in range(1<<planes)]
    return indexed(out, width, height, pal, alpha)


def encode4(indices, width, height):
    dest = bytearray(width*height//2)
    for n, pixel in enumerate(indices):
        if pixel >= 16:
            raise ValueError('A sprite uses at most 16 indices')
        y, x = divmod(n, width)
        at = ((y//8)*(width//8)+x//8)*32 + y%8*2
        for p in range(4):
            dest[at+p//2*16+p%2] |= ((pixel>>p)&1) << (7-x%8)
    return bytes(dest)


def character_ids(index):
    if index < 7:
        return 0x3f+index, 0x46+index, 0x7c+index
    return 0x4d+min(index-7,6), 0x54+index-7, 0x73+index-7+(index>=13)


def characters(rom, out, add, res, text):
    for i, name in enumerate(HEROES):
        path = 'characters/'+slug(name)
        dest = out/path
        dest.mkdir(parents=True)
        tile, color, label = character_ids(i)
        pal = colors(res[color])
        image = decode(res[tile], 4, 8, pal)
        if encode4(image.tobytes(), 64, 64) != res[tile] or name.upper() != text[label]['text']:
            raise ValueError('Portrait inventory mismatch for '+name)
        voice = rom[0xaf28+i] if i<7 else rom[0x4356+i-7] if i<13 else 25+i-13
        role = 'Hero' if i<7 else 'Planet boss' if i<13 else 'Rival'
        bonus = BONUS_IDS[i]
        meta = dict(name=name, role=role, bonuses=BONUSES[bonus], hero=i,
                    voice=f'voice-{voice:02x}', tiles=tile, palette=color, nameId=label)
        if role=='Planet boss':
            meta['homePlanet'] = PLANETS[i-7]
        elif i < 7:
            meta['homePlanet'] = text[0x11+i]['text'].split('\n')[2].strip()
        image.save(dest/'portrait.png')
        write(dest/'palette.json', rgbhex(pal))
        links = [meta['voice'],f'text-{label:02x}',f'resource-{tile:02x}',f'resource-{color:02x}']
        if i>=13:
            links.insert(0,'hero-'+str(27-i))
            meta['sharedArt'] = 'Rip and Shred share pixel indices. A shape change affects both.'
        write(dest/'character.json', meta)
        add(f'hero-{i}', 'characters', name, path+'/portrait.png',
            palette=rgbhex(pal), width=64, height=64, editable=True,
            related=links, details=meta, source=dict(tiles=tile, palette=color),
            attachments=[path+'/character.json',path+'/palette.json'])


BONUS_IDS = [0,1,2,3,4,5,6,0,1,2,3,4,5,1,4]


def paint(rom, model, color):
    start = 0x590d
    return colors(rom[start+color*32:start+color*32+12]+rom[start+model*32+12:start+model*32+32])


def dealer(rom):
    """$81:8CF4 and $81:90A1 use three parallel planet columns and packed BCD prices."""
    prices, stock = {}, {}
    for i,planet in enumerate(PLANETS):
        stock[planet] = []
        for slot in range(3):
            model = MODELS[rom[0x929c+i+6*slot]]
            stock[planet].append(model)
            pos = 0x92ae + 4*i + rom[0x9294+slot]
            price = int(rom[pos:pos+4][::-1].hex())
            if prices.setdefault(model,price) != price:
                raise ValueError(f'Inconsistent dealer prices for {model}')
    return {name:prices[name] for name in MODELS}, stock


def vehicle_stats(rom, model):
    # $92:E593 copies these five rows before applying upgrades and planet effects.
    return {field:rom[0x966f8+5*i+model] for i,field in
            enumerate(('topSpeed','acceleration','tireStat0ED7','cornering','jump'))}


def showroom(rom, res, model, color):
    pal = colors(res[0x21])
    ramp = rom[0x9570+color]
    if ramp != 255:
        pal[16:32] = colors(res[0x25][ramp:ramp+32])
    tiles, grid = res[0x26+model], res[0x2b+model]
    sheet = decode(tiles, 8, 16, pal)
    image = indexed(bytes(224*120),224,120,pal)
    for row in range(15):
        for col in range(28):
            tile = word(grid, 2*((row+11)*32+col+2))-0xa3
            if tile>=0:
                x, y = tile%16*8, tile//16*8
                image.paste(sheet.crop((x,y,x+8,y+8)),(col*8,row*8))
    return image


def cars(rom, out, add, res):
    prices, stock = dealer(rom)
    headings = list(rom[0x5b4c:0x5b6c])
    flips = list(rom[0x5b6c:0x5b8c])
    for car, name in enumerate(MODELS):
        start = word(rom,0x5c0c+car*2)
        path = 'vehicles/'+slug(name)
        dest = out/path
        (dest/'racing').mkdir(parents=True)
        (dest/'palettes').mkdir()
        paint_ids = [4,0,2,5,3]
        color = paint_ids[car]
        pal = paint(rom, car, color)
        write(dest/'palettes/race.json',[rgbhex(paint(rom,car,p)) for p in range(9)])
        images = []
        choices = []
        for p in range(6):
            if rom[0x9570+p] != 255:
                filename = f'palettes/showroom-{p}.png'
                showroom(rom,res,car,p).save(dest/filename)
                choices.append(path+'/'+filename)
        showroom(rom,res,car,color).save(dest/'showroom.png')
        sheet = indexed(bytes(48*9*48*5),48*9,48*5,pal)
        for j in range(45):
            idx = start+j
            address = FRAME_BASE+idx*FRAME_SIZE
            data = rom[address:address+FRAME_SIZE]
            image = decode(data,4,6,pal)
            if encode4(image.tobytes(),48,48) != data:
                raise ValueError('Race frame round trip failed')
            images.append(image)
            file = f'{path}/racing/frame-{j:02}.png'
            image.save(out/file)
            sheet.paste(image, (j%9*48,j//9*48))
            add(f'frame-{idx:03}', 'frames', f'{name} · {j:02}', file,
                palette=rgbhex(pal), width=48, height=48, editable=True,
                source=span(address,address+FRAME_SIZE), related=[f'car-{car}'],
                details=dict(model=car, index=idx, frame=j, pose='Flat' if j<13 else 'Tilted',
                             paint=color, note='Use the original palette. The first five colors change with car paint.'))
        sheet.save(dest/'sheet.png')
        rotation = indexed(bytes(48*32*48),48*32,48,pal)
        for k,j in enumerate(headings):
            img = images[j]
            rotation.paste(img.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if flips[k] else img,(k*48,0))
        rotation.save(dest/'rotation.png')
        info = dict(model=name, firstFrame=start, frames=45, paint=color,
                    headings=headings, mirror=flips, tiltTable=list(rom[0x203a:0x213a]))
        write(dest/'animations.json', info)
        write(dest/'properties.json',dict(name=name,modelId=car,price=prices[name],
              source='Cartridge tables',paint=color,baseStats=vehicle_stats(rom,car),
              availableOn=[planet for planet in stock if name in stock[planet]]))
        add(f'car-{car}', 'vehicles', name, path+'/showroom.png', width=224, height=120,
            animation=path+'/rotation.png', paints=choices, palette=rgbhex(pal),
            related=[f'frame-{i:03}' for i in range(start,start+45)]+[f'resource-{0x26+car:02x}',f'resource-{0x2b+car:02x}',
              'data-handling','data-stock','data-loadouts',f'scene-{0x2b+car:02x}'],
            details=dict(model=car,frames=45,headings=32),
            attachments=[path+'/'+f for f in ('sheet.png','animations.json','properties.json','palettes/race.json','rotation.png')])
    (out/'effects').mkdir(exist_ok=True)
    for j in range(5):
        idx = 225+j
        address = FRAME_BASE+idx*FRAME_SIZE
        path = f'effects/shared-{j}.png'
        pal = paint(rom, 6, 4)
        decode(rom[address:address+FRAME_SIZE],4,6,pal).save(out/path)
        add(f'frame-{idx:03}','effects',f'Crash · {j+1}',path, width=48,height=48,
            palette=rgbhex(pal), editable=True, source=span(address,address+FRAME_SIZE),
            details=dict(index=idx, note='Shared across all vehicles. Preview uses paint 4.'))
