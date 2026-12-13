// Offline APU player. Read a reconstructed 64 KiB ARAM image on stdin,
// return interleaved stereo PCM, a 38-bit sample usage mask and voice pitch.
// Neither the image nor the recordings are compiled into this executable.
#include "sc_audio_clock_profile.h"
#include "sc_static_apu.h"
#include "static_snes.hpp"
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

namespace {
uint64_t clock_now, usage, voice_pitch;
uint8_t regs[128];
char error[256];
bool recording;

void check(int ok) {
    if (!ok) {
        std::fprintf(stderr, "APU preview failed: %s\n", error);
        std::exit(2);
    }
}
void advance(uint64_t ticks) {
    clock_now += ticks;
    check(sc_static_apu_sync_to_master(clock_now, error, sizeof(error)));
}
void write_port(unsigned port, uint8_t value) {
    check(sc_static_apu_cpu_write_port(clock_now, port, value, error, sizeof(error)));
}
void wait_port(uint8_t value) {
    for (int i=0; i<1000; ++i) {
        advance(2048);
        int ok = 0;
        const auto result = sc_static_apu_cpu_read_port(clock_now, 2, &ok, error, sizeof(error));
        check(ok);
        if (result == value) return;
    }
    std::fprintf(stderr, "APU did not acknowledge command.\n");
    std::exit(2);
}
void command(uint8_t id, uint8_t parameter) {
    static uint8_t phase = 0x80;
    phase ^= 0xc0;
    write_port(3, parameter);
    write_port(2, phase | id);
    wait_port(phase);
}
void on_dsp(void *, uint16_t, uint8_t address, uint8_t value) {
    if (address >= sizeof(regs)) return;
    regs[address] = value;
    if (!recording || address != 0x4c) return;
    for (unsigned i=0; i<8; ++i) {
        if (!(value & (1u<<i))) continue;
        const auto *v = regs + i*16;
        if (v[4]<38) usage |= UINT64_C(1) << v[4];
        if (v[4]==0) voice_pitch = v[2] + ((v[3]&63)<<8);
    }
}
void on_pcm(void *, int16_t left, int16_t right) {
    const int16_t pair[] = {left,right};
    std::fwrite(pair, sizeof(int16_t), 2, stdout);
}
}

int main(int argc, char **argv) {
    if (argc != 3) return 1;
    const int effect = std::atoi(argv[1]); // -1 selects the loaded song
    const int seconds = std::atoi(argv[2]);
    if (effect < -1 || effect > 31 || seconds < 1 || seconds > 60) return 1;
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    check(sc_static_apu_acquire(error, sizeof(error)));
    // Enter at the last IPL upload's entry point. The game driver initializes
    // all DSP voices and ports. The stock $1400 idle sequence is silent.
    auto &s = SC_STATIC_SNES::smp;
    if (std::fread(s.apuram, 1, 65536, stdin) != 65536) return 1;
    s.regs.pc = 0x0400;
    s.status.iplrom_enable = false;
    SCStaticTraceCallbacks trace{};
    trace.dsp_write = on_dsp;
    sc_static_apu_set_trace_callbacks(&trace);
    wait_port(0x80);
    write_port(2, 0x80);
    advance(SC_AUDIO_CLOCK_MASTER_HZ/20);
    recording = true;
    sc_static_apu_set_sink(on_pcm, nullptr);
    if (effect == -1) {
        command(1, 2);
    } else {
        // $81:D09D sets these parameters before its dynamic effect.
        if (effect == 31) { command(12, 1); command(13, 3); }
        command(2, static_cast<uint8_t>(effect));
    }
    advance(uint64_t(seconds) * SC_AUDIO_CLOCK_MASTER_HZ);
    sc_static_apu_release();
    // Emit metadata last so the entire preview need not be buffered here.
    std::fwrite(&usage, sizeof(usage), 1, stdout);
    std::fwrite(&voice_pitch, sizeof(voice_pitch), 1, stdout);
    return std::ferror(stdout) ? 1 : 0;
}
