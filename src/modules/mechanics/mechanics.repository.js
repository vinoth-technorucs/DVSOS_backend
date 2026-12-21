const prisma = require('../../config/db');

const mechanicSelect = {
  id: true,
  locationId: true,
  employeeCode: true,
  fullName: true,
  mobileNo: true,
  category: true,
  specialization: true,
  maxVehicleLimit: true,
  statsYear: true,
  openingMonthlyCount: true,
  openingYearlyCount: true,
  totalCompletedCount: true,
  notes: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  location: {
    select: {
      id: true,
      locationName: true,
      locationCode: true
    }
  },
  _count: {
    select: {
      workAssignments: true
    }
  }
};

const listMechanics = async ({ where, skip, take }) => {
  const [mechanics, total] = await Promise.all([
    prisma.mechanic.findMany({
      where,
      select: mechanicSelect,
      orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
      skip,
      take
    }),
    prisma.mechanic.count({ where })
  ]);

  return { mechanics, total };
};

const findAllMechanics = async ({ where }) => {
  return prisma.mechanic.findMany({
    where,
    select: mechanicSelect,
    orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }]
  });
};

const findMechanicById = async (id, db = prisma) => {
  return db.mechanic.findUnique({
    where: { id: Number(id) },
    select: mechanicSelect
  });
};

const findMechanicByEmployeeCode = async (employeeCode, db = prisma) => {
  return db.mechanic.findUnique({
    where: { employeeCode: String(employeeCode).trim() },
    select: mechanicSelect
  });
};

const createMechanic = async (data, db = prisma) => {
  return db.mechanic.create({
    data,
    select: mechanicSelect
  });
};

const updateMechanic = async (id, data, db = prisma) => {
  return db.mechanic.update({
    where: { id: Number(id) },
    data,
    select: mechanicSelect
  });
};

const deleteMechanic = async (id, db = prisma) => {
  return db.mechanic.delete({
    where: { id: Number(id) }
  });
};

const findLocationsForLookup = async () => {
  return prisma.location.findMany({
    select: {
      id: true,
      locationCode: true,
      locationName: true
    }
  });
};

module.exports = {
  mechanicSelect,
  listMechanics,
  findAllMechanics,
  findMechanicById,
  findMechanicByEmployeeCode,
  createMechanic,
  updateMechanic,
  deleteMechanic,
  findLocationsForLookup
};
