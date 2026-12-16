"""Test native audio against the offline reference using the private library."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import subprocess
from . import audio, score15


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--frames', type=int, default=3600)
    parser.add_argument('--jobs', type=int, default=4)
    args = parser.parse_args()
    if args.frames < 200:
        parser.error('need at least 200 frames')
    executable = audio._compile(compare_score=True)
    data = score15.private_audio()
    banks = audio._banks(data)
    images = {s: audio._aram(data, banks, s) for s in range(3, 8)}

    def run(job):
        song, effect, mixed = job
        frames = args.frames if effect < 0 and mixed != 2 else 500
        result = subprocess.run([executable, str(frames), str(effect), str(mixed)],
                                input=images[song], capture_output=True)
        if result.returncode:
            print(f'{job} {result.stderr.decode().strip()}')
            return None
        return tuple(map(int, result.stdout.split()))

    jobs = [(s, -1, m) for m in (0, 1, 2) for s in images] + [(6, e, 0) for e in range(32)]
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        results = list(pool.map(run, jobs))
    if None in results:
        raise SystemExit(f'{results.count(None)} / {len(results)} failed')
    pairs, writes = map(sum, zip(*results))
    print(f'{len(results)} scenarios, {pairs:,} stereo pairs, {writes:,} timed writes matched')


if __name__ == '__main__':
    main()
