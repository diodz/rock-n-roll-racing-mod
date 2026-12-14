"""Generate the WebAssembly and browser course registries from game/content.

Validate authoring errors before building. The runtime independently checks
the geometry before installing a course and tests pickups on the live road.
"""
import argparse
import json
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / 'game/content'
KINDS = ('slip', 'damage', 'cash', 'charge', 'repair')


def fields(obj, *keys):
    if type(obj) is not dict or obj.keys() != set(keys):
        raise ValueError(f'expected fields {", ".join(keys)}')


def number(value, low, high):
    if type(value) is not int or not low <= value <= high:
        raise ValueError(f'expected an integer in {low}..{high}, got {value!r}')


def array(values, low, high):
    if type(values) is not list or not low <= len(values) <= high:
        raise ValueError(f'expected a list of length {low}..{high}')
    return values


def validate(c):
    fields(c, 'version', 'id', 'name', 'laps', 'route', 'checkpoints', 'hills', 'hazards', 'pickups')
    number(c['version'], 1, 1)
    # IDs 240..247 belong to user tracks and 255 selects the championship.
    number(c['id'], 37, 239)
    number(c['laps'], 1, 9)
    name = c['name']
    if type(name) is not str or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9 -]{0,30}', name):
        raise ValueError('expected a short ASCII course name')
    for cell in array(c['route'], 16, 64) + array(c['checkpoints'], 15, 15):
        number(cell, 0, 63)
    route = c['route']
    if len(set(route)) != len(route):
        raise ValueError('a loop cannot visit a cell twice')
    straights = set()
    for i, cell in enumerate(route):
        after = route[(i+1) % len(route)]
        if abs(after % 8 - cell % 8) + abs(after // 8 - cell // 8) != 1:
            raise ValueError(f'cells {cell} and {after} do not share an edge')
        if after - cell == cell - route[i-1]:
            straights.add(cell)
    if route[0] not in straights:
        raise ValueError('the first cell must be a straight')
    straights.remove(route[0])
    gates = set(c['checkpoints'])
    if [cell for cell in route[1:] if cell in gates] != c['checkpoints']:
        raise ValueError('expected 15 different checkpoints in driving order after the start')

    def decorate(cell):
        number(cell, 0, 63)
        if cell not in straights:
            raise ValueError(f'cell {cell} must be an unused straight away from the start')
        straights.remove(cell)

    for hill in array(c['hills'], 0, 64):
        fields(hill, 'cell', 'heights')
        decorate(hill['cell'])
        heights = array(hill['heights'], 7, 7)
        for h in heights:
            number(h, 0, 4)
        if heights[0] or heights[-1] or any(abs(a-b) > 2 for a, b in zip(heights, heights[1:])):
            raise ValueError('hills must start and end at zero and change at most two levels at once')
    for hazard in array(c['hazards'], 0, 64):
        fields(hazard, 'cell', 'slot', 'effect')
        decorate(hazard['cell'])
        # The graphics pass masks four positions, but the collision table
        # has just three trigger rectangles per orientation ($81:C4FE).
        number(hazard['slot'], 1, 3)
        number(hazard['effect'], 1, 6)
    occupied = set()
    for item in array(c['pickups'], 0, 32):
        fields(item, 'x', 'y', 'kind')
        number(item['x'], 0, 382)
        number(item['y'], 0, 113)
        if item['kind'] not in KINDS:
            raise ValueError(f'expected a pickup kind from {KINDS}')
        for x in (item['x'], item['x']+1):
            pos = (x, item['y'])
            if pos in occupied:
                raise ValueError(f'overlapping pickup at {pos}')
            occupied.add(pos)


def load_courses():
    courses = {}
    for path in sorted(CONTENT.glob('*.json')):
        try:
            course = json.loads(path.read_text(encoding='utf-8'))
            validate(course)
            if course['id'] in courses:
                raise ValueError(f"duplicate course ID {course['id']}")
            courses[course['id']] = course
        except ValueError as exc:
            raise ValueError(f'{path.name}: {exc}') from exc
    if not courses:
        raise ValueError('empty course catalog')
    return [courses[key] for key in sorted(courses)]


def braces(items):
    return '{' + ','.join(map(str, items)) + '}'


def initializer(c):
    lines = [
        '{',
        f'    .version={c["version"]}, .id={c["id"]}, .name="{c["name"]}", .laps={c["laps"]},',
        f'    .length={len(c["route"])}, .route={braces(c["route"])},',
        f'    .checkpoints={braces(c["checkpoints"])},',
    ]
    for field, rows in (
        ('hill', [(h['cell'], braces(h['heights'])) for h in c['hills']]),
        ('hazard', [(h['cell'], h['slot'], h['effect']) for h in c['hazards']]),
        ('pickup', [(p['x'], p['y'], 'RNR_TRACK_' + p['kind'].upper()) for p in c['pickups']]),
    ):
        if rows:
            lines.append(f'    .{field}_count={len(rows)}, .{field}s={{')
            lines.extend(f'        {braces(row)},' for row in rows)
            lines.append('    },')
    lines.append('},')
    return '\n'.join(lines)


def preview(c):
    route = ','.join(map(str, c['route']))
    return (f"  {{id:{c['id']},name:'{c['name']}',route:[{route}],laps:{c['laps']},"
            f"hills:{len(c['hills'])},pickups:{len(c['pickups'])}}}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='fail on stale files without writing')
    args = parser.parse_args()
    try:
        courses = load_courses()
    except ValueError as exc:
        parser.error(str(exc))
    outputs = {
        CONTENT / 'courses.inc': ('/* Generated by scripts/course_catalog.py from game/content */\n'
                                  + '\n'.join(map(initializer, courses)) + '\n'),
        ROOT / 'web/course-catalog.js': (
            '// Generated by scripts/course_catalog.py from game/content/*.json\n'
            'export const extraCourses=[\n' + ',\n'.join(map(preview, courses)) + '\n];\n'),
    }
    for path, text in outputs.items():
        data = text.encode('utf-8')
        if path.is_file() and path.read_bytes() == data:
            continue
        if args.check:
            parser.error(f'{path.name} is stale. Run python scripts/course_catalog.py')
        path.write_bytes(data)


if __name__ == '__main__':
    main()
