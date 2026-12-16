/* Native music and effect scheduler. All times are in 1/32 sample clocks.
 * Attribute time to tracker operations so that even simultaneous changes
 * reach the mixer in the right order on either side of a sample boundary.
 * See docs/SCORE15.md and the differential audio test. */
#include "rnr_score15.h"
#include "rnr_modulate15.h"
#include <string.h>
#ifdef RNR_COMPARE_SCORE
extern void compare_write15(uint64_t ticks, uint8_t address, uint8_t value);
#endif

#ifdef RNR_SCORE_TRACE
#include <stdio.h>
#define TRACE15(...) printf(__VA_ARGS__)
#else
#define TRACE15(...) ((void)0)
#endif

enum { START, READY, WAIT, BEAT, VOICE, NEXT_VOICE, OUTPUT, NEXT_OUTPUT,
       POLL, ACK, CLOCK };

static void resetVoice(RnrScore15 *s, unsigned i, uint16_t cursor,
                       uint8_t slot, uint8_t priority) {
    Channel15 *v = s->voice + i;
    Channel15 old = *v;
    memset(v, 0, sizeof(*v));
    memcpy(v->env, old.env, sizeof(v->env));
    v->contour = old.contour;
    v->pan = old.pan;
    v->panStep = old.panStep;
    v->fade = old.fade;
    v->cursor = cursor;
    v->slot = slot;
    v->priority = priority;
    v->active = v->duration = 1;
    s->keyOff |= (1u << i);
}

static void song(RnrScore15 *s, const uint8_t *ram, int play, uint64_t timer) {
    memcpy(s->envelopes, ram + (play ? 0x2018 : 0x1527), sizeof(s->envelopes));
    for (unsigned i=0; i<8; ++i)
        resetVoice(s, i, play ? 0x2000 + 3*i : 0x15a2, 255, 255);
    s->timer = timer >> 4;
    s->tempo = 133;
    s->divider = s->pending = 0;
}

/* Share all eight voices. Prefer an existing instance of a non-layering
 * effect, then idle voices, finally the lowest priority eligible voice. */
static unsigned effect(RnrScore15 *s, const uint8_t *ram, unsigned slot) {
    if (slot>=32) return 15;
    unsigned time = 17, priority = ram[0x156e + slot] & 127;
    unsigned lowest = 255, pick = 0;
    int i;
    if (!(ram[0x156e + slot] & 128)) {
        for (i=7; i>=0; --i) {
            if (s->voice[i].slot == slot) { time += 13; goto found; }
            time += 15;
        }
        time += 2;
    }
    time += 2;
    for (i=7; i>=0; --i) {
        if (!s->voice[i].active) { time += 9; goto found; }
        time += 15;
    }
    time += 4 - 2;
    for (i=7; i>=0; --i) {
        if (lowest >= s->voice[i].priority) {
            pick = i;
            lowest = s->voice[i].priority;
            time += 24;
        } else time += 17;
    }
    time += 19 - 2;
    if (priority < lowest) return time + 7;
    i = pick;
    time += 2;
found:
    resetVoice(s, i, ram[0x152e + slot] | (ram[0x154e + slot]<<8), slot, priority);
    return time + 441;
}

/* A change of tempo preserves the current eight-bit divider, even when
 * it takes a wrap to match the new value. The tick latch is four bits. */
static void timerAt(RnrScore15 *s, uint64_t time) {
    uint64_t now = time >> 4;
    uint64_t n = now - s->timer;
    unsigned period = s->tempo ? s->tempo : 256;
    unsigned first = period - s->divider;
    if (s->divider >= period) first += 256;
    s->timer = now;
    if (n >= first) {
        n -= first;
        s->pending = (s->pending + 1 + n/period) & 15;
        s->divider = n % period;
    } else s->divider += n;
}

static unsigned readByte(Channel15 *v, const uint8_t *ram, uint64_t *t) {
    unsigned b = ram[v->cursor++];
    *t += (v->cursor & 255) ? 22 : 25;
    return b;
}

static unsigned readWord(Channel15 *v, const uint8_t *ram, uint64_t *t) {
    unsigned low = readByte(v,ram,t);
    return low | (readByte(v,ram,t)<<8);
}

static int push(Channel15 *v, uint16_t address) {
    if (v->used > sizeof(v->stack)-2) return 0;
    v->stack[v->used++] = address;
    v->stack[v->used++] = address>>8;
    return 1;
}
static unsigned top(Channel15 *v) {
    return v->stack[v->used-2] | (v->stack[v->used-1]<<8);
}

static void pollCommand(RnrScore15 *s, uint64_t time, unsigned resume) {
    s->resume = resume;
    s->event = POLL;
    s->at = time + 25;
}

static void channel(RnrScore15 *s, const uint8_t *ram) {
    Channel15 *v = s->voice+s->index;
    unsigned mask = 1u<<s->index;
    uint64_t t = s->at;
    TRACE15("%llu voice %u %04x\n", (unsigned long long)t, s->index, v->cursor);
    if (!v->active) { pollCommand(s, t+10, NEXT_VOICE); return; }
    v->output = 1;
    if (--v->duration) { t+=44; goto modulate; }
    t += 42;
    for (unsigned events=0; events<256; ++events) {
        unsigned a, b;
        TRACE15("%llu fetch %04x\n", (unsigned long long)t, v->cursor);
        unsigned op = readByte(v,ram,&t);
        t += 8;
        if (op == 0xb9) {
            t += 33+18;
            op = readByte(v,ram,&t);
            op = op ? 5 : s->arg[0];
        }
        if (op < 128) {
            t += 4;
            uint64_t begin = t;
            unsigned duration = v->fixed ? v->fixed : readByte(v,ram,&t);
            if (op && !v->legato) s->keyOn |= mask, s->keyOff |= mask;
            t = begin + note15(v,ram,op,duration,(unsigned)(t-begin));
            goto modulate;
        }
        t += 33;
        switch (op) {
        case 0x80: goto stop;
        case 0x81: v->cursor = readWord(v,ram,&t); t += 37; break;
        case 0x82:
            a = readWord(v,ram,&t);
            if (!push(v,v->cursor)) goto stop;
            v->cursor = a;
            t += 53+38;
            break;
        case 0x83:
            if (v->used<2) goto stop;
            v->cursor = top(v);
            v->used -= 2;
            t += 11+38;
            break;
        case 0x84:
            a = readByte(v,ram,&t);
            if (v->used > sizeof(v->stack)-3 || !push(v,v->cursor)) goto stop;
            v->stack[v->used++] = a;
            t += 35+38+20;
            break;
        case 0x85:
            if (v->used<3) goto stop;
            if (--v->stack[v->used-1]) {
                v->cursor = v->stack[v->used-3] | (v->stack[v->used-2]<<8);
                t += 42;
            } else { v->used -= 3; t += 29; }
            break;
        case 0x86: v->fixed = readByte(v,ram,&t); t+=17; break;
        case 0x88: v->transpose = readByte(v,ram,&t); t+=17; break;
        case 0x89: v->sample = readByte(v,ram,&t); t+=16; break;
        case 0x8c:
            v->contourRate = readByte(v,ram,&t);
            v->contour = readWord(v,ram,&t);
            v->contourOffset = v->contourClock = 1;
            v->manual = 255;
            v->adsr = v->hold = 0;
            v->gain = ram[v->contour];
            t += 90+36;
            break;
        case 0x8d: v->detune = readByte(v,ram,&t); t+=17; break;
        case 0x8e: case 0x8f:
            v->vibratoSign = op==0x8e ? 1 : 255;
            v->vibratoDelay = readByte(v,ram,&t);
            v->vibratoDepth = readByte(v,ram,&t);
            v->swing = v->vibratoPeriod = readByte(v,ram,&t);
            t += op==0x8e ? 62 : 58;
            break;
        case 0x90:
            v->glide = readByte(v,ram,&t);
            if (v->cursor==0x1843) v->glide=s->arg[1];
            t+=17;
            break;
        case 0x91: v->vibratoSign=0; t+=11; break;
        case 0x92: v->releaseAfter=readByte(v,ram,&t); v->releaseBefore=0; t+=25; break;
        case 0x93: v->releaseBefore=readByte(v,ram,&t); v->releaseAfter=0; t+=25; break;
        case 0x94:
            v->slideStep=readByte(v,ram,&t);
            v->slideRate=readByte(v,ram,&t);
            t+=31;
            break;
        case 0x95: v->slideRate=0; t+=11; break;
        case 0x97:
            a = readByte(v,ram,&t);
            if (a>36) goto stop;
            memcpy(v->env, a ? s->envelopes+7*(a-1) : ram+0x1424, 7);
            t += 251;
            v->adsr=255;
            v->manual=v->hold=0;
            break;
        case 0xa2:
            for (a=0; a<7; ++a) v->env[a] = readByte(v,ram,&t);
            t+=27+22*7+2*6+3;
            /* fall through */
        case 0x9b:
            v->adsr=255;
            v->manual=v->hold=0;
            t+=25;
            break;
        case 0x9c: v->hold=255; t+=11; break;
        case 0x9e: case 0x9f: v->legato=op==0x9f ? 255 : 0; t+=11; break;
        case 0xa4:
            a = readByte(v,ram,&t);
            for (b=0;b<8;++b)
                s->random = 2*s->random + (((s->random>>27)^(s->random>>30))&1);
            if (!push(v,v->cursor+2*a)) goto stop;
            v->cursor += 2*((a*(s->random>>24))>>8);
            v->cursor = readWord(v,ram,&t);
            t+=140+38+85+32*8;
            break;
        case 0xa5: case 0xa6: case 0xa7: case 0xa9:
            a = readByte(v,ram,&t);
            b = 1u<<(a&7);
            t += 34;
            if (op==0xa5) { s->flags[a>>3] |= b; t+=30; }
            if (op==0xa6) { s->flags[a>>3] &= ~b; t+=32; }
            if (op==0xa7) {
                t+=23;
                if (s->flags[a>>3]&b) { v->cursor=readWord(v,ram,&t); t+=3+37; }
                else { v->cursor+=2; t+=2+27; }
            }
            if (op==0xa9) {
                t+=23;
                if (!(s->flags[a>>3]&b)) { v->cursor-=2; v->duration=1; t+=2+34; goto modulate; }
                t+=3;
            }
            break;
        case 0xb0: v->fade=readByte(v,ram,&t); t+=17; break;
        case 0xb3: v->volume=readByte(v,ram,&t); v->pan=readByte(v,ram,&t); t+=31; break;
        case 0xb4: v->panStep=readByte(v,ram,&t); t+=17; break;
        case 0xb5: a=readByte(v,ram,&t); t+=27+effect(s,ram,a); break;
        case 0xb6:
            a=readByte(v,ram,&t);
            t+=15;
            timerAt(s,t-3);
            s->tempo=a;
            break;
        case 0xb8: --v->cursor; v->duration=1; t+=6+2+34; goto modulate;
        default: goto stop;
        }
    }
stop:
    s->keyOff |= mask;
    v->active = v->output = v->priority = 0;
    v->slot = 255;
    s->at = t+43;
    s->event = NEXT_VOICE;
    return;
modulate:
    TRACE15("%llu modulate %u\n",(unsigned long long)t,s->beat);
    t+=modulate15(v,ram,s->beat);
    pollCommand(s,t,NEXT_VOICE);
}
static void queue(RnrScore15 *s, uint64_t at, unsigned reg, unsigned value) {
    RnrWrite15 *w = s->writes + s->count++;
    w->reg = (uint8_t)reg;
    w->value = (uint8_t)value;
    w->at = at;
}

static uint8_t scale(uint8_t volume) {
    return volume<128 ? volume/2 : (uint8_t)(-((256-volume)/2));
}

static void output(RnrScore15 *s) {
    unsigned base = 16*s->index;
    Channel15 *v = s->voice+s->index;
    uint64_t t = s->at;
    if (!v->output) { pollCommand(s,t+12,NEXT_OUTPUT); return; }
    if (v->left>=128) t-=3;
    queue(s,t+88,base,scale(v->left));
    if (v->right>=128) t-=3;
    queue(s,t+171,base+1,scale(v->right));
    queue(s,t+186,base+2,v->pitch);
    queue(s,t+201,base+3,v->pitch>>8);
    queue(s,t+216,base+4,v->sample);
    queue(s,t+235,base+7,v->gain);
    pollCommand(s,t+238,NEXT_OUTPUT);
}

static void dispatch(RnrScore15 *s, const uint8_t *ram) {
    uint64_t t=s->at;
    switch (s->event) {
    case START:
        if (!s->index) {
            queue(s,t+25,0x6c,0xf3);
            queue(s,t+35,0x0c,0);
            queue(s,t+45,0x1c,0);
            t+=75;
        }
        queue(s,t,ram[0x1257+s->index],ram[0x1272+s->index]);
        if (++s->index==26) { s->event=READY; s->at=t+9813; }
        else s->at=t+26;
        break;
    case READY:
        s->acknowledged = 0x80;
        s->event=WAIT;
        s->at=t+3;
        break;
    case WAIT:
        if (s->command!=0x80) { s->at=t+7; break; }
        song(s,ram,0,t+43);
        queue(s,t+88,0x6c,0x33);
        s->event=BEAT;
        s->at=t+8139;
        break;
    case BEAT:
        TRACE15("%llu beat %u\n",(unsigned long long)t,s->beat+1);
        ++s->beat;
        queue(s,t+23,0x4c,s->keyOn);
        queue(s,t+38,0x3d,0);
        s->keyOn=0;
        s->index=0;
        s->event=VOICE;
        s->at=t+48;
        break;
    case VOICE: channel(s,ram); break;
    case NEXT_VOICE:
        t+=10;
        if (++s->index<8) {
            s->event=VOICE;
            s->at=t;
        } else {
            queue(s,t,0x5c,s->keyOff);
            queue(s,t+17,0x0c,s->master);
            queue(s,t+26,0x1c,s->master);
            s->keyOff=0;
            s->index=0;
            s->event=OUTPUT;
            s->at=t+38;
        }
        break;
    case OUTPUT: output(s); break;
    case NEXT_OUTPUT:
        if (++s->index<8) {
            s->event=OUTPUT;
            s->at=t+12;
        } else {
            queue(s,t+10,0x5c,0);
            pollCommand(s,t+10+(s->first?5:13)+18,CLOCK);
            s->first=0;
        }
        break;
    case POLL:
        if ((s->command&0xc0)==(s->acknowledged^0xc0)) {
            s->phase=s->command;
            s->at=t+54;
            s->event=ACK;
        } else {
            s->at=t+18;
            s->event=s->resume;
        }
        break;
    case ACK:
        TRACE15("%llu phase %02x\n",(unsigned long long)t,s->phase&0xc0);
        s->acknowledged=s->phase&0xc0;
        s->event=s->resume;
        t+=11;
        switch (s->phase&63) {
        case 1: song(s,ram,s->parameter==2,t+8090); s->master=127; t+=8102; break;
        case 2: t+=25+effect(s,ram,s->parameter); s->master=127; break;
        case 11: s->flags[s->parameter>>3]|=1u<<(s->parameter&7); t+=60; break;
        case 12: case 13: s->arg[(s->phase&63)-12]=s->parameter; t+=10; break;
        default: break;
        }
        s->at=t;
        break;
    case CLOCK:
        timerAt(s,t+9);
        s->carry+=s->pending;
        s->pending=0;
        if (s->carry>=4) { s->carry-=4; s->event=BEAT; s->at=t+48; }
        else pollCommand(s,t+20+18,CLOCK);
        break;
    }
}

void rnr_score15_reset(RnrScore15 *s, uint64_t ticks) {
    memset(s,0,sizeof(*s));
    rnr_mixer15_reset(&s->mixer);
    s->mixer.ticks=s->at=ticks;
    s->mixer.frames=(ticks>>5)+((ticks&31)>=28);
    s->first=1;
    s->arg[0]=5;
    s->arg[1]=8;
    s->random=0x1b09133a;
}

void rnr_score15_write(RnrScore15 *s, unsigned port, uint8_t value) {
    if (port==2) s->command=value;
    if (port==3) s->parameter=value;
}

uint8_t rnr_score15_read(const RnrScore15 *s, unsigned port) {
    return port==2 ? s->acknowledged : 0;
}

int rnr_score15_valid(const RnrScore15 *s) {
    if (!s || !rnr_mixer15_valid(&s->mixer) || s->event>CLOCK ||
        s->at<s->mixer.ticks || s->timer>(s->at>>4) ||
        s->pending>15 || s->first>1 || s->next>s->count || s->count>8 ||
        (s->event==START ? s->index>=26 :
         (s->event==VOICE || s->event==NEXT_VOICE || s->event==OUTPUT ||
          s->event==NEXT_OUTPUT) ? s->index>=8 : s->index>26)) return 0;
    if ((s->event==ACK || s->event==POLL) && s->resume!=CLOCK &&
        ((s->resume!=NEXT_VOICE && s->resume!=NEXT_OUTPUT) || s->index>=8)) return 0;
    uint64_t time=s->mixer.ticks;
    for (unsigned i=s->next;i<s->count;++i) {
        const RnrWrite15 *w=s->writes+i;
        if (w->at<time || w->at>s->at || w->reg>127) return 0;
        time=w->at;
    }
    for (unsigned i=0;i<8;++i)
        if (s->voice[i].used>sizeof(s->voice[i].stack)) return 0;
    return 1;
}

int rnr_score15_until(RnrScore15 *s, uint8_t *ram, uint64_t ticks,
                      RnrMixer15Sink sink, void *context) {
    if (!ram || !rnr_score15_valid(s) || ticks<s->mixer.ticks) return 0;
    for (;;) {
        while (s->next<s->count && s->writes[s->next].at<=ticks) {
            RnrWrite15 *w=s->writes+s->next++;
            if (!rnr_mixer15_until(&s->mixer,ram,w->at,sink,context)) return 0;
            TRACE15("%llu =%02x %02x\n",(unsigned long long)w->at,w->reg,w->value);
#ifdef RNR_COMPARE_SCORE
            compare_write15(w->at,w->reg,w->value);
#endif
            rnr_mixer15_write(&s->mixer,w->reg,w->value);
        }
        if (s->at>ticks) break;
        s->next=s->count=0;
        dispatch(s,ram);
    }
    return rnr_mixer15_until(&s->mixer,ram,ticks,sink,context);
}
