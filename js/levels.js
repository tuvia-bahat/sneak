/* SNEAK, part 1: fifteen floor plans of a building, each a little harder than the one before.
 * Only stealth: corridors, rooms, guards and a safe. Each later part will add one new idea.
 * A guard who stands still is in a corner, or has his back to a wall and keeps turning.
 * No hints live here on purpose. Check any change with tools/verify.html. */
(function (root) {
  'use strict';

  const LEVELS = [
    {
      name: 'First Job', par: 15,
      plan: [
        '.S.',
        'hhh',
        'h.h',
        'hhh',
        '.E.',
      ],
      open: ['h1:1', 'h4:1'],
      items: { E: '1,4', $: '1,0' },
      furniture: [],
      guards: [
        { at: [0, 1], dir: 'r', route: [[2, 3], [0, 3]] },
      ],
    },
    {
      name: 'Look Around', par: 20,
      plan: [
        '.S..',
        'hhh.',
        'h.hA',
        'hhh.',
        '.E..',
      ],
      open: ['h1:1', 'h4:1', 'v3:2'],
      items: { E: '1,4', $: '1,0' },
      furniture: [],
      guards: [
        { at: [2, 2], dir: 'u', spin: ['u', 'u', 'u', 'u', 'r', 'r', 'r', 'r', 'd', 'd', 'd', 'd', 'r', 'r', 'r', 'r'] },
      ],
    },
    {
      name: 'The Lure', par: 20,
      plan: [
        '.S..',
        'hhh.',
        'h.hA',
        'hhh.',
        '.E..',
      ],
      open: ['h1:1', 'h4:1', 'v3:2'],
      items: { E: '1,4', $: '1,0' },
      furniture: [],
      guards: [
        { at: [3, 2], dir: 'l' },
      ],
    },
    {
      name: 'Front Desk', par: 20,
      plan: [
        '.S.',
        'hhh',
        'h.h',
        'hhh',
        '.E.',
      ],
      open: ['h1:1', 'h4:1'],
      items: { E: '1,4', $: '1,0' },
      furniture: [],
      guards: [
        { at: [2, 1], dir: 'd' },
      ],
    },
    {
      name: 'Back Office', par: 20,
      plan: [
        '.S..',
        'hhh.',
        'h.hA',
        'h.hA',
        'hhh.',
        '.E..',
      ],
      open: ['h1:1', 'h5:1', 'v3:2-3'],
      items: { E: '1,5', $: '1,0' },
      furniture: [],
      guards: [
        { at: [3, 3], dir: 'u' },
        { at: [2, 3], dir: 'u', route: [[3, 2]] },
      ],
    },
    {
      name: 'Double Shift', par: 25,
      plan: [
        '.S..',
        'hhh.',
        'h.hA',
        'h.hA',
        'hhh.',
        '.E..',
      ],
      open: ['h1:1', 'h5:1', 'v3:2-3'],
      items: { E: '1,5', $: '1,0' },
      furniture: [],
      guards: [
        { at: [3, 3], dir: 'u' },
        { at: [2, 1], dir: 'd', route: [[1, 4], [2, 3]] },
      ],
    },
    {
      name: 'Long Way', par: 25,
      plan: [
        '.S..',
        'hhhh',
        'h.h.',
        'hhhh',
        '.h.h',
        'hhhh',
        '..E.',
      ],
      open: ['h1:1', 'h6:2'],
      items: { E: '2,6', $: '1,0' },
      furniture: [],
      guards: [
        { at: [0, 5], dir: 'r' },
        { at: [1, 3], dir: 'r', route: [[3, 1], [0, 1]] },
      ],
    },
    {
      name: 'Decoy', par: 25,
      plan: [
        '.S.',
        'hhh',
        'h.h',
        'hhh',
        'h.h',
        'hhh',
        '.E.',
      ],
      open: ['h1:1', 'h6:1'],
      items: { E: '1,6', $: '1,0' },
      furniture: [],
      guards: [
        { at: [2, 3], dir: 'u', spin: ['u', 'u', 'u', 'u', 'l', 'l', 'l', 'l', 'd', 'd', 'd', 'd', 'l', 'l', 'l', 'l'] },
        { at: [0, 3], dir: 'u', route: [[2, 1]] },
      ],
    },
    {
      name: 'The Yard', par: 30,
      plan: [
        '.S..',
        'hhhh',
        'h.h.',
        'hhhh',
        '.h.h',
        'hhhh',
        '..E.',
      ],
      open: ['h1:1', 'h6:2'],
      items: { E: '2,6', $: '1,0' },
      furniture: [],
      guards: [
        { at: [0, 5], dir: 'r' },
        { at: [3, 3], dir: 'l', route: [[0, 1]] },
      ],
    },
    {
      name: 'Loading Bay', par: 30,
      plan: [
        '.S.',
        'hhh',
        'h.h',
        'hhh',
        'h.h',
        'hhh',
        'h.h',
        'hhh',
        '.E.',
      ],
      open: ['h1:1', 'h8:1'],
      items: { E: '1,8', $: '1,0' },
      furniture: [],
      guards: [
        { at: [0, 1], dir: 'r' },
        { at: [2, 3], dir: 'd', route: [[0, 7], [0, 3]] },
      ],
    },
    {
      name: 'The Annex', par: 35,
      plan: [
        '..S..',
        'hhhhh',
        'h.h.h',
        'hhhhh',
        'h.h.h',
        'hhhhh',
        '..E..',
      ],
      open: ['h1:2', 'h6:2'],
      items: { E: '2,6', $: '2,0' },
      furniture: [],
      guards: [
        { at: [0, 3], dir: 'u', spin: ['u', 'u', 'u', 'r', 'r', 'r', 'd', 'd', 'd', 'r', 'r', 'r'] },
        { at: [2, 5], dir: 'u', route: [[4, 3], [2, 3]] },
      ],
    },
    {
      name: 'Blind Corner', par: 35,
      plan: [
        '..S..',
        'hhhhh',
        'h.h.h',
        'h.h.h',
        'hhhhh',
        'h...h',
        'hhhhh',
        '..E..',
      ],
      open: ['h1:2', 'h7:2'],
      items: { E: '2,7', $: '2,0' },
      furniture: [],
      guards: [
        { at: [4, 1], dir: 'l' },
        { at: [2, 1], dir: 'd', route: [[0, 4], [2, 4]] },
      ],
    },
    {
      name: 'East Wing', par: 35,
      plan: [
        '.S.',
        'hhh',
        'h.h',
        'hhh',
        '.h.',
        'hhh',
        'h.h',
        'hhh',
        '.E.',
      ],
      open: ['h1:1', 'h8:1'],
      items: { E: '1,8', $: '1,0' },
      furniture: [],
      guards: [
        { at: [0, 5], dir: 'd' },
        { at: [0, 3], dir: 'u', route: [[0, 1], [2, 3]] },
      ],
    },
    {
      name: 'Night Shift', par: 40,
      plan: [
        '..S..',
        'hhhhh',
        'h.h.h',
        'h.h.h',
        'hhhhh',
        'h...h',
        'hhhhh',
        '..E..',
      ],
      open: ['h1:2', 'h7:2'],
      items: { E: '2,7', $: '2,0' },
      furniture: [],
      guards: [
        { at: [0, 4], dir: 'u', spin: ['u', 'u', 'r', 'r', 'd', 'd', 'r', 'r'] },
        { at: [0, 1], dir: 'r', route: [[4, 1], [4, 4]] },
      ],
    },
    {
      name: 'The Branch', par: 65,
      plan: [
        '..VVV..',
        '..VVV..',
        'AhhhhhB',
        'AhCCChB',
        'AhCCChB',
        'AhCCChB',
        'hhhhhhh',
        'DDDhFFF',
        'DDDhFFF',
        'DDDhFFF',
        '..EEE..',
      ],
      open: ['h2:3', 'v1:3', 'v6:3', 'h6:3', 'h7:1', 'h7:5', 'h10:3'],
      items: { E: '3,10', $: '3,0' },
      furniture: [],
      guards: [
        { at: [5, 2], dir: 'l' },
        { at: [3, 2], dir: 'u', route: [[3, 6]] },
      ],
    },
  ];

  root.SNEAK = root.SNEAK || {};
  root.SNEAK.LEVELS = LEVELS;
})(typeof window !== 'undefined' ? window : globalThis);
