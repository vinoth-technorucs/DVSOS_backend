const DEFAULT_CATEGORY_RULES = [
  {
    categoryCode: 'SPECIAL',
    displayName: 'Priority',
    discountType: 'PERCENTAGE',
    discountValue: 10,
    maxDiscountAmount: null,
    priceMultiplier: 1.0,
    description: 'Priority customer eligible for automatic discount configured by Admin',
    isActive: true
  },
  {
    categoryCode: 'NORMAL',
    displayName: 'Regular',
    discountType: 'NONE',
    discountValue: 0,
    maxDiscountAmount: null,
    priceMultiplier: 1.0,
    description: 'Standard customer pricing with regular service rates',
    isActive: true
  },
  {
    categoryCode: 'PROBLEMATIC',
    displayName: 'Watchlist',
    discountType: 'NONE',
    discountValue: 0,
    maxDiscountAmount: null,
    priceMultiplier: 2.0,
    description: 'Watchlist customer with Admin-managed price multiplier and restricted discounts',
    isActive: true
  }
];

const seedCustomerCategoryRules = async (prisma) => {
  for (const rule of DEFAULT_CATEGORY_RULES) {
    await prisma.customerCategoryRule.upsert({
      where: { categoryCode: rule.categoryCode },
      update: {},
      create: rule
    });
  }

  const existingTaxSetting = await prisma.serviceCenterSetting.findFirst({
    where: {
      serviceCenterId: null,
      locationId: null,
      settingKey: 'default_tax_rate'
    }
  });

  if (!existingTaxSetting) {
    const firstCenter = await prisma.serviceCenter.findFirst({
      where: { isActive: true },
      orderBy: { id: 'asc' },
      select: { tax: true }
    });
    const parsedTax = parseFloat(String(firstCenter?.tax || '').replace(/[^\d.]/g, ''));
    const initialTaxRate = Number.isFinite(parsedTax) && parsedTax >= 0 && parsedTax <= 100
      ? parsedTax
      : 18;

    await prisma.serviceCenterSetting.create({
      data: {
        serviceCenterId: null,
        locationId: null,
        settingKey: 'default_tax_rate',
        settingValue: String(initialTaxRate),
        valueType: 'NUMBER',
        description: 'Global default GST / tax rate percentage applied automatically to job cards',
        isActive: true
      }
    });
  }

  console.log('Customer category rules and tax setting seeded');
};

module.exports = {
  DEFAULT_CATEGORY_RULES,
  seedCustomerCategoryRules
};
