/* Offline differential. No game assets or synthesized samples leave memory. */
#include "sc_audio_clock_profile.h"
#include "sc_static_apu.h"
#include "static_snes.hpp"
#include "rnr_score15.h"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <utility>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

struct Write { uint64_t at; unsigned reg, value; };
static std::deque<Write> expected;
static std::deque<std::pair<int16_t,int16_t>> samples;
static uint64_t master, pairs, writes;
static unsigned frame;
static char error[256];

static void trace(void *, uint16_t, uint8_t reg, uint8_t value) {
    expected.push_back({sc_audio_clock_closed_form(master,0)+SC_STATIC_SNES::smp.clock,reg,value});
}
extern "C" void compare_write15(uint64_t at, uint8_t reg, uint8_t value) {
    Write w = expected.empty() ? Write{} : expected.front();
    if (w.at!=at || w.reg!=reg || w.value!=value) {
        fprintf(stderr,"frame %u, write %llu, expected %llu %02x=%02x, got %llu %02x=%02x\n",
            frame,(unsigned long long)writes,(unsigned long long)w.at,w.reg,w.value,
            (unsigned long long)at,reg,value);
        exit(1);
    }
    ++writes;
    expected.pop_front();
}
static void collect(void *, int16_t l, int16_t r) { samples.emplace_back(l,r); }
static void compare(void *, int16_t l, int16_t r) {
    if (samples.empty() || samples.front()!=std::make_pair(l,r)) {
        fprintf(stderr,"frame %u at stereo pair %llu got %d,%d\n",frame,(unsigned long long)pairs,l,r);
        exit(1);
    }
    ++pairs;
    samples.pop_front();
}

int main(int argc, char **argv) {
#ifdef _WIN32
    _setmode(_fileno(stdin),_O_BINARY);
#endif
    uint8_t ram[65536];
    if (argc!=4 || fread(ram,1,sizeof ram,stdin)!=sizeof ram) return 2;
    const unsigned frames=atoi(argv[1]);
    const int effect=atoi(argv[2]), mixed=atoi(argv[3]);
    SCStaticTraceCallbacks callbacks{nullptr,nullptr,trace,nullptr,nullptr};
    master=186;
    if (!sc_static_apu_acquire(error,sizeof error)) return 2;
    sc_static_apu_set_sink(collect,nullptr);
    sc_static_apu_set_trace_callbacks(&callbacks);
    if (!sc_static_apu_sync_to_master(master,error,sizeof error) ||
        !sc_static_apu_install(ram+0x400,0x400,0xfc0,0) ||
        !sc_static_apu_install(ram+0x3800,0x3800,49936,0) ||
        !sc_static_apu_install(ram+0x1400,0x1400,1105,0) ||
        !sc_static_apu_install(ram+0x2000,0x2000,0x1800,1)) return 2;
    RnrScore15 score;
    rnr_score15_reset(&score,sc_audio_clock_closed_form(master,0));
    uint8_t phase=0;
    auto write=[&](unsigned p, uint8_t v) {
        sc_static_apu_cpu_write_port(master,p,v,error,sizeof error);
        rnr_score15_write(&score,p,v);
    };
    for (frame=1;frame<=frames;++frame) {
        int ok=0;
        int ready=sc_static_apu_cpu_read_port(master,2,&ok,error,sizeof error);
        if (!ok || ready!=rnr_score15_read(&score,2)) {
            fprintf(stderr,"Port mismatch on frame %u\n",frame);
            return 1;
        }
        if (!phase && ready==0x80) write(2,phase=ready);
        unsigned cmd=0, value=0;
        if (frame==134 && effect<0) { cmd=1; value=2; }
        if (frame==170 && effect>=0) { cmd=2; value=effect; }
        if (mixed==2 && frame>170) {
            // Replacing a live effect, externally released waits, and
            // the motor's variable pitch and glide controls.
            switch (frame) {
            case 175: case 178: cmd=2; value=20; break;
            case 185: cmd=11; value=11; break;
            case 220: cmd=2; value=28; break;
            case 241: cmd=11; value=13; break;
            case 303: cmd=12; value=1; break;
            case 304: cmd=13; value=3; break;
            case 305: case 327: cmd=2; value=31; break;
            case 364: cmd=12; value=17; break;
            case 418: cmd=2; value=29; break;
            }
        } else if (mixed==1 && frame>170) {
            if (frame%347==0) { cmd=1; value=1; }
            else if (frame%347==16) { cmd=1; value=2; }
            else if (frame%41==0) { cmd=11; value=frame%2 ? 11 : 13; }
            else if (frame%7==0) { cmd=2; value=(frame/7)%31+1; }
        }
        if (cmd && phase==ready) { phase^=0xc0; write(3,value); write(2,phase|cmd); }
        master+=357366;
        if (!sc_static_apu_sync_to_master(master,error,sizeof error)) {
            fprintf(stderr,"%s\n",error);
            return 1;
        }
        uint64_t target=sc_audio_clock_closed_form(master,0);
        if (!rnr_score15_until(&score,ram,target,compare,nullptr) ||
                samples.size()>1 || (!expected.empty() && expected.front().at<=target)) {
            fprintf(stderr,"Incomplete output at frame %u, %zu extra samples, %zu writes\n",
                frame,samples.size(),expected.size());
            return 1;
        }
    }
    printf("%llu %llu\n",(unsigned long long)pairs,(unsigned long long)writes);
    sc_static_apu_release();
}
