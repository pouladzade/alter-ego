import { describe, expect, it } from 'vitest';
import { EMPTY_ROLE, hostsOf, roleDraft, toRole } from './role';

describe('the role form', () => {
  it('takes websites in any form and keeps plain host names', () => {
    expect(hostsOf('https://www.linkedin.com/in/me?x=1\nXing.com, www.linkedin.com')).toEqual([
      'www.linkedin.com',
      'xing.com',
    ]);
    expect(hostsOf('  \n ')).toEqual([]);
  });

  it('says what is missing, and nothing for a complete role', () => {
    expect(Object.keys(toRole(EMPTY_ROLE).errors).sort()).toEqual(['duty', 'name', 'sites']);
    const draft = { ...EMPTY_ROLE, name: 'Scout', duty: 'Looks.', sites: 'linkedin.com' };
    expect(toRole({ ...draft, perDay: '' }).errors).toHaveProperty('perDay');
    const { role, errors } = toRole(draft);
    expect(errors).toEqual({});
    expect(role).toMatchObject({ sites: ['linkedin.com'], may: [], perDay: 10 });
    if (role) expect(toRole(roleDraft(role)).role).toEqual(role);
  });
});
