import { describe, expect, it, vi } from 'vitest';
import contract from '@saas-template/contracts/client-contract.json';
import fixtures from '@saas-template/contracts/response-fixtures.json';
import { getAdminProducts, getAdminUserDetail } from '../src/api/catalog';

describe('admin response contract', () => {
  it('uses the documented method and decodes the product list', async () => {
    const request = vi.fn().mockResolvedValueOnce(fixtures.adminProducts).mockResolvedValueOnce([null]);
    const { method, path } = contract.requests.adminProducts;
    await expect(getAdminProducts(request)).resolves.toEqual(fixtures.adminProducts);
    expect(request).toHaveBeenLastCalledWith(path, { method });
    await expect(getAdminProducts(request)).rejects.toThrow('invalid product data');
  });

  it('uses the documented method and checks nested user detail fields before rendering', async () => {
    const user = fixtures.adminUserDetail;
    const request = vi.fn()
      .mockResolvedValueOnce(user)
      .mockResolvedValueOnce({ ...user, _count: null })
      .mockResolvedValueOnce({ ...user, oneTimePurchases: [{ ...user.oneTimePurchases[0], product: null }] })
      .mockResolvedValueOnce({ ...user, birthdate: 'not-a-date' });
    const { method, path } = contract.requests.adminUserDetail;
    await expect(getAdminUserDetail(request, user.id)).resolves.toEqual(user);
    expect(request).toHaveBeenLastCalledWith(path.replace(':userId', user.id), { method });
    for (let index = 0; index < 3; index += 1) {
      await expect(getAdminUserDetail(request, user.id)).rejects.toThrow('invalid user detail data');
    }
  });

  it.each([
    { id: 'another-account' },
    { subscriptions: [{ ...fixtures.adminUserDetail.subscriptions[0], currentPeriodStart: 'invalid' }] },
    { oneTimePurchases: [{ ...fixtures.adminUserDetail.oneTimePurchases[0], provider: { invalid: true } }] },
    { oneTimePurchases: [{ ...fixtures.adminUserDetail.oneTimePurchases[0], acceptedOffer: { name: { invalid: true } } }] },
  ])('rejects a wrong account or crash-prone billing history fields', async (changes) => {
    const data = { ...fixtures.adminUserDetail, ...changes };
    await expect(getAdminUserDetail(vi.fn().mockResolvedValue(data), fixtures.adminUserDetail.id))
      .rejects.toThrow('invalid user detail data');
  });
});
