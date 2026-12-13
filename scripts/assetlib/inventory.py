"""Resource relationships and human-facing views. Original bytes always live separately."""
import struct
from PIL import Image
from .catalog import write, word, span, DIRECTORY, FRAME_BASE, FRAME_SIZE, TEXT, VOICE_TABLE
from .graphics import colors, rgbhex, decode, indexed, MODELS, HEROES, PLANETS, character_ids, dealer, vehicle_stats

# US cartridge directory. Tiles, bit depth, map, color table, descriptive title.
SCENES = {
    # $81:8C95, $81:A562, $81:A678 and $81:AF73 reuse the same tiles.
    0x1a:(0x18,4,0x1b,'Car dealership · Buy and paint'),
    0x32:(0x18,4,0x34,'Select Hero'),
    0x33:(0x18,4,0x34,'Select Planet'),
    0x39:(0x38,4,0x3a,'Interplay logo'),
    0x3b:(0x18,4,0x3c,'Garage · Race, equipment, cars and travel'),
    0x63:(0x18,4,0x19,'Options · Music, sound and Larry'),
    0x64:(0x18,4,0x19,'Enter password'),
    0x6a:(0x69,4,0x6b,'Division results · Hangar'),
    0x76:(0x75,4,0x77,'Silicon & Synapse and Software Creations'),
    0x7b:(0x7a,8,0x7c,'Title screen · Racers and vehicles'),
    0x84:(0x18,4,0x19,'Race results · Podium and ribbons'),
    0x86:(0x85,4,0x89,'Spaceport · Landing platform'),
    0x88:(0x87,4,0x89,'Spaceport · Night skyline'),
    0x8b:(0x8a,4,0x8e,'Award ceremony · Audience'),
    0x8d:(0x8c,4,0x8e,'Award ceremony · Trophy and stage'),
    **{0x2b+i:(0x26+i,8,0x21,f'Showroom · {name}') for i,name in enumerate(MODELS)}
}
# Where the game swaps rows or tiles dynamically, export the underlying sheets.
SHEETS = {
    0x1c:(4,0x1d,8,'Car dealership · Merchant'), 0x1e:(4,0x1f,16,'Car dealership · Animated parts'),
    0x20:(8,0x21,16,'Showroom · Shared frame tiles'), 0x22:(4,0x24,16,'Garage · Upgrade levels'),
    0x23:(4,0x24,16,'Garage · Equipment, merchant and exit'),
    0x30:(2,0x19,16,'Menu font · Uppercase, numbers and symbols'),
    0x31:(2,0x1b,16,'Dealership font · Text and player banners'),
    0x35:(4,0x37,16,'Selection frames and player banners'),
    0x3d:(4,0x3e,16,'Garage · Equipment and player banners'),
    0x5c:(4,0x5d,8,'Planet disc · Shared texture'),
    0x65:(4,0x67,2,'Options · Arrow'), 0x66:(4,0x67,2,'Password · Cursor'),
    0x68:(4,None,4,'Vehicle shadow'),
    0x6c:(4,0x6d,16,'Hangar · Gantry and spacecraft'),
    0x71:(4,0x72,16,'Spaceflight · Ships, exhaust and The End'),
    0x73:(4,0x74,8,'Hangar · Portrait'), 0x78:(4,None,5,'Race terrain · Extra tiles'),
    0x79:(2,0x19,32,'Race HUD · Equipment symbols'),
    0x7d:(4,0x7f,16,'Title sprites · Logo, players and menu choices'),
    0x7e:(4,0x7f,16,'Difficulty · Rookie, Veteran and Warrior'),
    0x80:(4,0x81,16,'Race · Projectiles, smoke and place indicators'),
    0x82:(4,0x83,16,'Race · Explosion animation'), 0x8f:(4,0x90,16,'Award ceremony · Seven winners')
}
PALETTES = {0x19,0x1b,0x1d,0x1f,0x21,0x24,0x25,0x34,0x36,0x37,0x3a,0x3c,0x3e,
            *range(0x46,0x4d),*range(0x54,0x5c),*range(0x5d,0x63),0x67,0x6b,0x6d,0x6f,
            0x70,0x72,0x74,0x77,0x7c,0x7f,0x81,0x83,0x89,0x8e,0x90,3,7,11,15,19,23}


def compose(res, map_id):
    tile_id, planes, pal_id, _ = SCENES[map_id]
    data = res[tile_id]
    if 0x2b <= map_id <= 0x2f:
        # $81:9413 loads $20 followed immediately by the model's tile bank.
        data = res[0x20] + data
    tiles = decode(data,planes,16,alpha=False).tobytes()
    grid = res[map_id]
    w = 256
    h = len(grid)//64*8
    pal = colors(res[pal_id])
    pal[0] = (0,0,0)
    pix = bytearray(w*h)
    for i,(cell,) in enumerate(struct.iter_unpack('<H', grid)):
        index = cell&1023
        x, y = index%16*8, index//16*8
        bank = 0 if planes==8 else (cell>>10&7)*16
        if y*128+x>=len(tiles):
            continue
        for j in range(8):
            row = y+(7-j if cell&0x8000 else j)
            dest = (i//32*8+j)*w+i%32*8
            for k in range(8):
                col = x+(7-k if cell&0x4000 else k)
                pixel = tiles[row*128+col]
                pix[dest+k] = bank+pixel if pixel else 0
    # $81:C761 sets two horizontal screens each on BG1 and BG2.
    if map_id == 0x6a:
        pages = indexed(pix,w,h,pal,False)
        result = indexed(bytes(512*512),512,512,pal,False)
        for j in range(4):
            result.paste(pages.crop((0,j*256,256,(j+1)*256)), (j%2*256,j//2*256))
        return result
    if map_id == 0x84:
        h = 256
        pix = pix[:w*h]
    return indexed(pix,w,h,pal,False)


def _price(rom, pos):
    """Four bytes of packed decimal. The two least significant digits are first."""
    return int(rom[pos:pos+4][::-1].hex())


def workshop(rom, out, add, text, res):
    # $81:9586 chooses a label by item and level. Sprite tile IDs and palette
    # rows live in $81:9B82–9B95. Each item fills a 4x4 square of 8x8 tiles.
    pal = colors(res[0x24])
    parts = []
    for i in range(24):
        if i < 16:
            row, level = divmod(i,4)
            kind = ('Engine','Tires','Armor','Suspension')[row]
            order = (0,2,1,3)[row]
            label = word(rom,0x9667+2*order)+level
            price = _price(rom,0x9b96+12*order+4*(level-1)) if level else 0
            sheet, tile, attr = 0x22, row*64+level*4, rom[0x9b82+level]
        else:
            slot = i-16
            kind, level = 'Equipment', None
            label = 0x34+slot
            price = _price(rom,0x9bc6+4*slot)
            sheet, tile, attr = 0x23, rom[0x9b8e+slot], rom[0x9b86+slot]
        bank = attr>>1 & 7
        x, y = tile%16*8, tile//16*8
        image = decode(res[sheet],4,16,pal[bank*16:bank*16+16]).crop((x,y,x+32,y+32))
        name = text[label]['text'].strip()
        path = f'equipment/part-{label:02x}.png'
        image.save(out/path)
        item = dict(name=name, kind=kind, level=level, cost=price, tile=tile, paletteRow=bank)
        parts.append(item)
        add(f'part-{label:02x}','equipment',name,path,width=32,height=32,details=item,
            related=[f'tiles-{sheet:02x}','palette-24',f'text-{label:02x}','data-parts'])
    write(out/'gameplay/parts.json',parts)
    add('data-parts','gameplay','Garage · Parts, levels and prices','gameplay/parts.json',
        source=span(0x9b82,0x9be6),related=['tiles-22','tiles-23','data-upgrades'])


def _extras(out, add, res):
    # $6E is an interleaved Mode 7 map. Only the top-left 19x19 cells
    # contain the disc. The right byte of each word is a character pixel.
    data = res[0x6e]
    tiles = data[1::2]
    pixels = bytearray()
    for y in range(152):
        for x in range(19):
            tile = data[(128*(y//8)+x)*2]
            row = tile*64+(y%8)*8
            pixels.extend(tiles[row:row+8])
    paints = []
    for bank in range(7):
        path = f'cinematics/planet-{bank}.png'
        indexed(bytes(pixels),152,152,colors(res[0x70])[16*bank:16*bank+16]).save(out/path)
        paints.append(path)
    add('scene-6e','cinematics','Mode 7 · Rotating planet texture',paints[0],
        width=152,height=152,paints=paints,related=['resource-6e','palette-70'],
        details=dict(view='Flat source before rotation and scaling'))

    # $81:DE80 subtracts $20 from text characters for the first 64 cells.
    # The second half of $31 stores two split rows of PLAYER 1 and 2 art.
    font = decode(res[0x31],2,16,colors(res[0x1b])[:4])
    banner = indexed(bytes(128*16),128,16,colors(res[0x1b])[:4])
    for y in range(2):
        banner.paste(font.crop((0,32+16*y,128,40+16*y)),(0,8*y))
    path = 'interface/fonts/player-banner.png'
    banner.save(out/path)
    add('font-players','interface','Player banner · Letters and digits',path,width=128,height=16,
        related=['tiles-31','text-8a','text-8b','text-8c'])
    pal = colors(res[0x7f])[:16]
    for source, labels in ((0x7d, ('New Game','Password','V.S. Mode')),
                           (0x7e, ('Rookie','Veteran','Warrior'))):
        image = decode(res[source],4,16,pal)
        for i,name in enumerate(labels):
            y = (64 if source==0x7d else 0)+24*i
            line = image.crop((0,y,128,y+16))
            line = line.crop(line.getbbox())
            path = f'interface/fonts/label-{source:02x}-{i}.png'
            line.save(out/path)
            add(f'label-{source:02x}-{i}','interface',name,path,width=line.width,height=line.height,
                related=[f'tiles-{source:02x}','palette-7f'],details=dict(tile=y*2))
    # Seven 64x64 winners, in original hero order, one palette each.
    pal = colors(res[0x90])
    for i,name in enumerate(HEROES[:7]):
        sheet = decode(res[0x8f],4,16,pal[16*i:16*i+16])
        x, y = i%2*64, i//2*64
        path = f'cinematics/winner-{i}.png'
        sheet.crop((x,y,x+64,y+64)).save(out/path)
        add(f'winner-{i}','cinematics',name+' · Winner',path,width=64,height=64,
            related=[f'hero-{i}','tiles-8f','palette-90','scene-8d'])


def resource_labels():
    names = {}
    for i, name in enumerate(PLANETS):
        base = [4,12,0,16,8,20][i]
        for j, role in enumerate(('Terrain rows','Metatiles','Terrain tiles','Terrain palette')):
            names[base+j] = name+' · '+role
        names[0x91+i] = name+' · Demo input'
    for i,name in enumerate(HEROES):
        tile, pal, _ = character_ids(i)
        names[tile] = (name if i<13 else 'Rip + Shred')+' · Tiles'
        names[pal] = name+' · Palette'
    for i,name in enumerate(MODELS):
        names[0x26+i] = name+' · Showroom tiles'
        names[0x2b+i] = name+' · Showroom map'
    for k,(tile,_,pal,name) in SCENES.items():
        names[k] = name+' · Map'
        names.setdefault(tile,name+' · Tiles')
        names.setdefault(pal,name+' · Palette')
    for key,(_,_,_,name) in SHEETS.items():
        names[key] = name
    names.update({0x18:'Shared selection, garage and results tiles',
                  0x19:'Menu and results palette',0x25:'Showroom paint palettes',
                  0x6e:'Mode 7 · Planet tilemap and pixels',0x70:'Mode 7 · Planet colors'})
    for k in PALETTES:
        names.setdefault(k, f'Palette {k:02X}')
    for i in range(36):
        names[0x97+i] = f'Course {i+1:02} · Layout'
    return names


def graphics(out, add, res):
    for sub in ('interface','interface/fonts','interface/palettes','cinematics','equipment','effects'):
        (out/sub).mkdir(parents=True,exist_ok=True)
    for id in sorted(PALETTES):
        pal = colors(res[id])
        file = f'interface/palettes/{id:02x}'
        write(out/(file+'.json'), rgbhex(pal))
        indexed(bytes(range(len(pal))),16,len(pal)//16,pal,False).resize(
            (256,len(pal)),Image.Resampling.NEAREST).save(out/(file+'.png'))
        add(f'palette-{id:02x}','palettes',f'Palette {id:02X}',file+'.json',
            preview=file+'.png', related=[f'resource-{id:02x}'],palette=rgbhex(pal))
    for id,(planes,pal,cols,name) in SHEETS.items():
        sub = ('interface/fonts' if id in (0x30,0x31,0x7d,0x7e) else 'equipment' if id in (0x22,0x23,0x79)
               else 'effects' if id in (0x68,0x80,0x82) else 'cinematics' if id in (0x6c,0x71,0x8f) else 'interface')
        file = f'{sub}/tiles-{id:02x}.png'
        choices = []
        links = [f'resource-{id:02x}']
        primary = None
        if pal is not None:
            links.append(f'palette-{pal:02x}')
            banks = colors(res[pal])
            size = 1 << planes
            first = size if id in (0x22,0x23) else 0
            primary = banks[first:first+size]
            for i in range(0,len(banks),size):
                if i==first or size==4 and i>=32:
                    continue
                alt = f'{sub}/tiles-{id:02x}-row-{i//size}.png'
                decode(res[id],planes,cols,banks[i:i+size]).save(out/alt)
                choices.append(alt)
        image = decode(res[id],planes,cols,primary)
        image.save(out/file)
        details = dict(depth=planes, view='Indexed sheet · palette preview' if primary else 'Indexed sheet · grayscale slots')
        if id in (0x30,0x31):
            details.update(cell='8 × 8 pixels', characters='Space through underscore', glyphs=64)
        add(f'tiles-{id:02x}',sub.split('/')[0],name,file,width=image.width,height=image.height,
            related=links, paints=[file]+choices if choices else [],details=details)
    for id,(tile,depth,pal,name) in SCENES.items():
        sub = 'cinematics' if id in (0x39,0x6a,0x76,0x86,0x88,0x8b,0x8d) else 'interface'
        path = f'{sub}/scene-{id:02x}.png'
        image = compose(res,id)
        image.save(out/path)
        links = [f'resource-{id:02x}',f'resource-{tile:02x}',f'palette-{pal:02x}']
        if 0x2b <= id <= 0x2f:
            links.extend([f'car-{id-0x2b}', 'tiles-20'])
        add(f'scene-{id:02x}',sub,name,path,width=image.width,height=image.height,related=links,
            details=dict(depth=depth,view='Static tilemap. Runtime overlays and palette changes excluded.'))
    _extras(out, add, res)


def _handling(rom):
    # $92:E593 and $81:ABBC. Keep game units and signed byte increments.
    def row(start,n):
        return list(struct.unpack_from(f'<{n}b',rom,start))
    return dict(
        units='Native race values before in-race adjustments',
        models={model:vehicle_stats(rom,i) for i,model in enumerate(MODELS)},
        upgrades=dict(engine=dict(topSpeed=row(0x96711,4),acceleration=row(0x96715,4)),
                      tires=dict(tireStat0ED7=row(0x96719,4),cornering=row(0x9671d,4)),
                      suspension=dict(jump=row(0x96721,4)),armor=dict(health=row(0x213a,4))),
        planetDelta={planet:dict(tireStat0ED7=row(0x96725,6)[i],cornering=row(0x9672b,6)[i])
                     for i,planet in enumerate(PLANETS)},
        driverDelta={name:dict(topSpeed=rom[0xabed+i],acceleration=rom[0xabf4+i],
                               jump=rom[0xabfb+i],cornering=rom[0xac02+i])
                     for i,name in enumerate(HEROES[:7])})


def _rivals(rom):
    # $92:E616 chooses a block from each 6-pointer directory. $92:E6BC
    # walks its 21 rows, clamping before adding a signed modifier.
    stats = ('armorLevel','topSpeed','acceleration','tireStat0ED7','cornering','jump','charges')
    rows = []
    for i in range(12):
        pos = word(rom,0x96731+2*i)+0x88000
        if not 0x96749 <= pos <= 0x96d31-126:
            raise ValueError('Rival stat block outside the native table')
        limits = {}
        for j, field in enumerate(stats):
            p = pos+18*j
            limits[field] = dict(minimum=list(rom[p:p+6]),maximum=list(rom[p+6:p+12]),
                                 delta=list(struct.unpack_from('<6b',rom,p+12)))
        rows.append(dict(players=1+i//6,difficulty=('Rookie','Veteran','Warrior')[i%6//2],
                         divisionIndex=i%2,source=span(pos,pos+126),stats=limits))
    return dict(planetOrder=PLANETS,limits=rows,
        modelSlots={planet:[list(rom[0x2181+i*8+j:0x2185+i*8+j]) for j in (0,4)]
                    for i,planet in enumerate(PLANETS)},modelOrder=MODELS)


def _loadouts(rom, text):
    # $80:8A8C assigns the three equipment IDs. $81:AED7 changes them
    # into the order used by the garage labels, sprites and price tables.
    result = {}
    for i,model in enumerate(MODELS):
        slots = [rom[p+i] for p in (0x21b1,0x21b6,0x21bb)]
        labels = [0x34+rom[0xaf18+slots[0]],0x34+rom[0xaf18+slots[1]],0x3a+rom[0xaf1e+slots[2]]]
        result[model] = [dict(slot=j, equipmentId=slots[j],textId=k,name=text[k]['text'].strip())
                         for j,k in enumerate(labels)]
    return result


def inventory(rom, out, add, res, text, report):
    for sub in ('originals/resources','originals/compressed','unknown','text','gameplay'):
        (out/sub).mkdir(parents=True)
    write(out/'coverage.json',report)
    (out/'originals/directory.bin').write_bytes(rom[DIRECTORY:report['resources'][0]['offset']])
    (out/'originals/frames.bin').write_bytes(rom[FRAME_BASE:FRAME_BASE+230*FRAME_SIZE])
    (out/'originals/audio-banks.bin').write_bytes(rom[0x10000:VOICE_TABLE])
    (out/'originals/text-pointers.bin').write_bytes(rom[TEXT:word(rom,TEXT)])
    names = resource_labels()
    for loc in report['resources']:
        i = loc['id']
        path = f'originals/resources/{i:02x}.bin'
        packed = f'originals/compressed/{i:02x}.lzss'
        (out/path).write_bytes(res[i])
        (out/packed).write_bytes(rom[loc['offset']:loc['offset']+loc['length']])
        add(f'resource-{i:02x}', 'resources', f'{i:02X} · '+names.get(i,'Unidentified'),path,
            source=loc, attachments=[packed], details=dict(codec='LZSS',compressed=loc['length']))
    for region in report['ranges']:
        if region['kind'] == 'game tables':
            start = region['offset']
            (out/f'originals/tables-{start:06x}.bin').write_bytes(rom[start:start+region['length']])
        if region['kind'] != 'unresolved':
            continue
        start, size = region['offset'], region['length']
        path = f'unknown/{start:06x}.bin'
        data = rom[start:start+size]
        (out/path).write_bytes(data)
        add(f'unknown-{start:06x}', 'unknown', f"Unresolved · {region['cpu']}",path,
            source=region,details=dict(zeroBytes=data.count(0),uniqueBytes=len(set(data))))
    write(out/'text/strings.json', text)
    for row in text:
        idx = row['id']
        name = ' '.join((row['text'] or '').split()) or ('Unassigned' if row['text'] is None else 'Spaces')
        file = f'text/{idx:02x}.txt'
        (out/file).write_bytes((row['text'] or '').encode('utf-8'))
        related = [f'text-{row[k]:02x}' for k in ('suffixOf','aliasOf') if row.get(k)!=None]
        add(f'text-{idx:02x}', 'text',f'{idx:02X} · '+name[:42],file, text=row['text'], related=related,
            source=row.get('source'), details={k:v for k,v in row.items() if k not in ('hex','source','text')})
    schedule = []
    for i,planet in enumerate(PLANETS):
        begin = 0x2aa+rom[0x2a4+i]
        ids = list(rom[begin:begin+rom[0x29e+i]])
        schedule.append(dict(planet=planet, boss=HEROES[7+i], courses=ids,
                             qualifyingPoints=rom[0xaf12+i]*100,soloQualifyingPoints=rom[0xaf0c+i]*100))
    prices, stock = dealer(rom)
    upgrades = {kind:[_price(rom,start+4*i) for i in range(3)] for kind,start in
                (('engine',0x9b96),('tires',0x9bae),('armor',0x9ba2),('suspension',0x9bba))}
    tables = {
        'schedule': ('Career schedule',schedule),
        'vehicles': ('Vehicle pricing',prices),
        'handling': ('Vehicle stats, driver bonuses and planet modifiers',_handling(rom)),
        'rivals': ('Opponent stats by difficulty and division',_rivals(rom)),
        'loadouts': ('Equipment by vehicle',_loadouts(rom,text)),
        'stock': ('Dealer inventory by planet', stock),
        'upgrades': ('Garage upgrade prices',upgrades),
        'heading': ('Direction and mirror tables',dict(flat=list(rom[0x5b4c:0x5b6c]),
                    mirror=list(rom[0x5b6c:0x5b8c]),tilt=list(rom[0x203a:0x213a]))),
        'audio': ('Music rotation',list(rom[0x2f2:0x2f7])),
    }
    for key,(title,obj) in tables.items():
        file = f'gameplay/{key}.json'
        write(out/file,obj)
        add('data-'+key,'gameplay',title,file,details=dict(origin='Cartridge tables'))
    graphics(out,add,res)
    workshop(rom,out,add,text,res)
