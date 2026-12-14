"""Seeded scenery placement for the six course themes.

Coordinates here are strip indices (96 per row). The staging maps include
one extra row below the visible 114. Bank 92 pointers use byte offsets.
"""
from __future__ import annotations

import struct

from .catalog import word
from .track_background import stamp

WIDTH = 96
ROWS = 115


class RandomStream:
    """The overlapping little-endian registers at $92:A6C2 and $80:DC33."""
    def __init__(self, seed: bytes):
        if len(seed) != 10:
            raise ValueError('Expected a ten-byte course seed')
        self.state = bytearray(seed)

    def __call__(self):
        s = self.state
        low = ((word(s, 0) + 1) & 65535) + word(s, 3)
        struct.pack_into('<H', s, 6, low & 65535)
        # The next add sees the low byte just written to register 6.
        high = word(s, 2) + word(s, 5) + (low >> 16)
        struct.pack_into('<H', s, 8, high & 65535)
        s[:6] = s[3:9]
        return word(s, 1)

    def choose(self, mask, start, stop):
        # The game retries out-of-range draws. Modulo changes later objects.
        if not 0 <= start < stop or start > mask:
            raise ValueError('Invalid scenery choice')
        for _ in range(4096):
            n = self() & mask
            if start <= n < stop:
                return n
        raise ValueError('No eligible scenery choice')


class Scenery:
    def __init__(self, read, back, front, track):
        if len(back) != WIDTH * ROWS or len(front) != WIDTH * ROWS:
            raise ValueError('Incomplete course layers')
        self.read = read
        self.back = back
        self.front = front
        self.random = RandomStream(bytes([track]) * 10)

    def clean(self):
        # $92:A278 removes temporary flags before the final fill.
        for layer in (self.back, self.front):
            for i, cell in enumerate(layer):
                layer[i] = cell & 0xbffe

    def draw(self, pos, record, orient=True):
        flip = self.back[pos] & 2 if orient else 0
        if not flip or self.read(record+4) & 2:
            stamp(self.read, self.back, 2*pos, record, flip)

    def location(self, w, h):
        y = self.random.choose(0xfe, 0, 2*(ROWS-h))
        x = self.random.choose(0xfe, 0, 2*(WIDTH-w))
        return (self.read(0x907e+y) + x) // 2

    @staticmethod
    def fits(layer, pos, w, h, required=0):
        return all(layer[pos+y*WIDTH+x] == required for y in range(h) for x in range(w))

    def scatter(self, table, test=0, paint=0):
        """$92:A296. Test codes index the clearance checks at $A200."""
        read = self.read
        while record := read(table):
            w, h, count = read(record), read(record+2), read(table+2)
            for _ in range(count):
                pos = self.location(w, h)
                if test == 2:
                    if self.front[pos] & 0x4000:
                        self.front[pos] = read(record+6)
                    continue
                if test == 6:
                    # Find a clear row below this point and jitter the height.
                    end = (ROWS-h)*WIDTH
                    while self.back[pos] & 0xfffd:
                        pos += WIDTH
                        if pos >= end:
                            break
                    if pos >= end:
                        continue
                    pos += (self.random() & 1)*WIDTH
                    if pos >= end:
                        continue
                required = self.back[pos] & 2 if test in (6, 10) else 0
                if not self.fits(self.back, pos, w, h, required):
                    continue
                if test in (8, 10) and not self.fits(self.front, pos, w, h):
                    continue
                self.draw(pos, record, orient=paint == 4)
            table += 4

    def stacks(self, table):
        """$92:BC2F. One clearance test per stack, then several stamps."""
        read = self.read
        while w := read(table):
            h, count = read(table+2), read(table+4)
            step, n = read(table+6)//2, read(table+8)
            for _ in range(count):
                pos = self.location(w, h)
                if self.fits(self.back, pos, w, h):
                    for i in range(n):
                        self.draw(pos, read(table+10+2*i), orient=False)
                        pos += step
            table += 10 + 2*n

    def diagonals(self):
        """$92:B266. Up to five connected pieces, each nine rows high."""
        read = self.read
        for _ in range(250):
            y = self.random.choose(0xfe, 0, 0xda)
            x = self.random.choose(0xfe, 8, 0xb6)
            pos = (read(0x907e+y) + x) // 2
            flip = self.back[pos] & 2
            step = read(0xb2f7+flip) // 2
            n = 0
            while n < 5 and self.fits(self.back, pos+n*step, 1, 9, flip):
                n += 1
            if n >= 2:
                self.draw(pos, 0xa995)
                for _ in range(n-2):
                    pos += step
                    self.draw(pos, read(0xb2d4+2*(self.random() & 3)))
                self.draw(pos+step, 0xa9a9)

    def fill(self, table, varied=False):
        """$92:A547/A596. Fit vertical gaps from bottom right to top left."""
        read = self.read
        while n := read(table):
            if varied:
                mask, height, step = read(table+2), read(table+4), read(table+6)
                step = (step - 65536 if step >= 32768 else step) // 2
                if step > 0:
                    raise ValueError('Unexpected fill direction')
            else:
                height, step = n, 0
            if not 1 <= height <= ROWS:
                raise ValueError('Invalid fill height')
            for x in range(WIDTH-1, -1, -1):
                pos = (ROWS-1)*WIDTH + x
                run = 0
                while pos >= 0:
                    run = 0 if self.back[pos] & 0xfffd else run+1
                    if run == height:
                        record = (read(table+8+2*self.random.choose(mask, 0, n))
                                  if varied else read(table+2))
                        self.draw(pos, record)
                        run = 0
                        pos += step
                    pos -= WIDTH
            table += 8+2*n if varied else 4

    def patterns(self, table):
        """$92:A667. Replace vertical background markers on theme five."""
        read = self.read
        last = None
        while n := read(table):
            pattern = [read(table+2+2*i) for i in range(n)]
            handler = read(table+2+2*n)
            base, mask = {0xd9ab: (0xd9ba, 6), 0xd9c2: (0xd9d1, 14)}[handler]
            for x in range(WIDTH-1, -1, -1):
                pos = (ROWS-1)*WIDTH + x
                while pos >= (n-1)*WIDTH:
                    if all(self.back[pos-i*WIDTH] & 0xfffd == v for i,v in enumerate(pattern)):
                        pos -= (n-1)*WIDTH
                        self.draw(pos, read(base+(self.random() & mask)))
                        last = handler
                    pos -= WIDTH
            table += 4+2*n
        return last

    def decorate(self, terrain):
        # The selector also shares two bytes with the game's pickup RNG.
        # Only the background pattern pass can replace it after dispatch.
        handler = self.read(0xa22e+terrain*2)
        if handler == 0xb213:
            self.scatter(0xb195, 2, 6)
            self.scatter(0xb171, 6, 4)
            self.diagonals()
            self.scatter(0xb187, 10, 4)
            self.fill(0xb1a7, varied=True)
            self.clean()
            self.scatter(0xb1ef, 8)
            self.fill(0xb201)
        elif handler == 0xbb35:
            self.fill(0xbad5, varied=True)
            self.clean()
            self.stacks(0xbb5b)
            self.scatter(0xbb07)
            self.fill(0xbca7)
        elif handler == 0xc621:
            self.fill(0xc5bd, varied=True)
            self.fill(0xc5d7)
            self.clean()
            self.scatter(0xc5e5)
            self.fill(0xc607, varied=True)
        elif handler == 0xcf63:
            self.scatter(0xcf43, 2, 6)
            self.clean()
            self.scatter(0xcf09)
            self.fill(0xcf45, varied=True)
            self.fill(0xcf55)
        elif handler == 0xd971:
            handler = self.patterns(0xd991) or handler
            self.clean()
            self.scatter(0xd92f)
            self.fill(0xd9e1)
        elif handler == 0xe34d:
            self.clean()
            self.stacks(0xe36d)
            self.scatter(0xe3a3)
            self.fill(0xe3d5)
        else:
            raise ValueError(f'Unknown scenery handler {handler:04X}')
        return handler
