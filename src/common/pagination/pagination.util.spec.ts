import { describe, expect, it } from 'vitest';
import { buildPaginatedResult, resolvePagination } from './pagination.util.js';

describe('pagination.util', () => {
  describe('resolvePagination', () => {
    it('uses defaults when no input is provided', () => {
      expect(resolvePagination()).toEqual({ page: 1, limit: 12, skip: 0 });
    });

    it('supports pageSize alias and calculates skip accurately', () => {
      expect(resolvePagination({ page: 3, pageSize: 25 })).toEqual({
        page: 3,
        limit: 25,
        skip: 50,
      });
    });

    it('prefers limit over pageSize when both are passed', () => {
      expect(resolvePagination({ page: 2, limit: 15, pageSize: 25 })).toEqual({
        page: 2,
        limit: 15,
        skip: 15,
      });
    });

    it('clamps invalid page and excessive limit to safe bounds', () => {
      expect(resolvePagination({ page: -4, limit: 500 }, { maxLimit: 100 })).toEqual({
        page: 1,
        limit: 100,
        skip: 0,
      });
      expect(resolvePagination({ page: 0, limit: 0 })).toEqual({
        page: 1,
        limit: 12,
        skip: 0,
      });
    });
  });

  describe('buildPaginatedResult', () => {
    it('handles empty datasets cleanly', () => {
      expect(buildPaginatedResult([], 0, 1, 12)).toEqual({
        data: [],
        total: 0,
        page: 1,
        limit: 12,
        pageSize: 12,
        totalPages: 0,
        hasNextPage: false,
        hasPreviousPage: false,
      });
    });

    it('computes metadata for multi-page datasets', () => {
      const first = buildPaginatedResult(['a'], 45, 1, 20);
      expect(first).toMatchObject({
        total: 45,
        page: 1,
        limit: 20,
        pageSize: 20,
        totalPages: 3,
        hasNextPage: true,
        hasPreviousPage: false,
      });

      const middle = buildPaginatedResult(['b'], 45, 2, 20);
      expect(middle).toMatchObject({
        totalPages: 3,
        hasNextPage: true,
        hasPreviousPage: true,
      });

      const last = buildPaginatedResult(['c'], 45, 3, 20);
      expect(last).toMatchObject({
        totalPages: 3,
        hasNextPage: false,
        hasPreviousPage: true,
      });
    });
  });
});
