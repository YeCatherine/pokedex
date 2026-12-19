import { clearRefine, readRefine, toFilterInput, writeRefine } from './refine';

const url = (s: string) => new URLSearchParams(s);

describe('refine in the URL', () => {
  it('reads only the parameters that are present; empty means cleared', () => {
    expect(readRefine(url('q=fast+water'))).toEqual({});
    expect(readRefine(url('q=x&types=ember,water&min=speed:90,attack:80&sort=defense&item=1'))).toEqual({
      types: ['ember', 'water'],
      minStats: [
        { name: 'speed', value: 90 },
        { name: 'attack', value: 80 }
      ],
      sortBy: 'defense',
      evolvesWithItem: true
    });
    expect(readRefine(url('types=&min=&sort=&item=0'))).toEqual({
      types: [],
      minStats: [],
      sortBy: null,
      evolvesWithItem: false
    });
  });

  it('drops what the catalogue cannot have instead of sending it', () => {
    expect(readRefine(url('types=a,b,c&min=luck:9,speed:0,speed:abc,hp:70&sort=colour'))).toEqual({
      types: ['a', 'b'],
      minStats: [{ name: 'hp', value: 70 }],
      sortBy: null
    });
  });

  it('round-trips through the URL and keeps the question', () => {
    const refine = { types: ['water'], minStats: [{ name: 'speed', value: 75 }], sortBy: null, evolvesWithItem: false };
    const next = writeRefine(url('q=fast+water+creatures'), refine);
    expect(next.get('q')).toBe('fast water creatures');
    expect(readRefine(next)).toEqual(refine);
    expect(clearRefine(next).toString()).toBe('q=fast+water+creatures');
  });

  it('sends only edited fields as the GraphQL filter', () => {
    expect(toFilterInput({})).toBeNull();
    const input = toFilterInput({ types: [] });
    expect(JSON.parse(JSON.stringify(input))).toEqual({ types: [] });
  });
});
