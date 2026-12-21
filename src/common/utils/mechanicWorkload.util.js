const MAX_MECHANIC_ACTIVE_VEHICLES = 3;

const INACTIVE_ASSIGNMENT_STATUS_CODES = [
  'ON_HOLD',
  'COMPLETED',
  'MECHANICAL_COMPLETED',
  'BODY_SHOP_COMPLETED',
  'WATER_WASH_COMPLETED',
  'CANCELLED',
  'REJECTED'
];

const COMPLETED_ASSIGNMENT_STATUS_CODES = [
  'COMPLETED',
  'MECHANICAL_COMPLETED',
  'BODY_SHOP_COMPLETED',
  'WATER_WASH_COMPLETED'
];

const EXCLUDED_HISTORY_ASSIGNMENT_STATUS_CODES = [
  'ON_HOLD',
  'CANCELLED',
  'REJECTED'
];

const FINAL_JOB_CARD_STATUS_CODES = [
  'DELIVERED',
  'REJECTED',
  'CANCELLED'
];

const EXCLUDED_HISTORY_JOB_CARD_STATUS_CODES = [
  'REJECTED',
  'CANCELLED'
];

const normalizeIds = (ids = []) => {
  return Array.from(new Set(ids.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)));
};

const getIdFieldFilter = (field, normalizedIds) => {
  return field === 'assignedUserId'
    ? { assignedUserId: { in: normalizedIds } }
    : { mechanicId: { in: normalizedIds } };
};

const getMechanicActiveJobCounts = async (
  db,
  ids = [],
  { locationId = null, excludeJobCardId = null, idField = 'mechanicId' } = {}
) => {
  const normalizedIds = normalizeIds(ids);
  const countMap = new Map();

  if (normalizedIds.length === 0) {
    return countMap;
  }

  const parsedLocationId = locationId ? Number(locationId) : null;
  const parsedExcludeJobCardId = excludeJobCardId ? Number(excludeJobCardId) : null;

  const assignments = await db.workAssignment.findMany({
    where: {
      ...getIdFieldFilter(idField, normalizedIds),
      completedAt: null,
      ...(parsedLocationId ? { locationId: parsedLocationId } : {}),
      ...(parsedExcludeJobCardId ? { jobCardId: { not: parsedExcludeJobCardId } } : {}),
      OR: [
        { statusId: null },
        {
          status: {
            statusCode: { notIn: INACTIVE_ASSIGNMENT_STATUS_CODES }
          }
        }
      ],
      jobCard: {
        OR: [
          { currentStatusId: null },
          {
            currentStatus: {
              statusCode: { notIn: FINAL_JOB_CARD_STATUS_CODES }
            }
          }
        ]
      }
    },
    select: {
      assignedUserId: true,
      mechanicId: true,
      jobCardId: true
    }
  });

  const jobCardSets = new Map();
  assignments.forEach((assignment) => {
    const key = idField === 'assignedUserId' ? assignment.assignedUserId : assignment.mechanicId;
    if (!key) return;
    if (!jobCardSets.has(key)) {
      jobCardSets.set(key, new Set());
    }
    jobCardSets.get(key).add(assignment.jobCardId);
  });

  normalizedIds.forEach((id) => {
    countMap.set(id, jobCardSets.get(id)?.size || 0);
  });

  return countMap;
};

const getMechanicPeriodVehicleCounts = async (
  db,
  ids = [],
  { locationId = null, referenceDate = new Date(), idField = 'mechanicId', targetYear = null } = {}
) => {
  const normalizedIds = normalizeIds(ids);
  const statsMap = new Map();

  if (normalizedIds.length === 0) {
    return statsMap;
  }

  const ref = new Date(referenceDate);
  const currentYear = ref.getFullYear();
  const year = targetYear ? Number(targetYear) : currentYear;
  const month = year === currentYear ? ref.getMonth() : 11;
  const startOfYear = new Date(year, 0, 1, 0, 0, 0, 0);
  const startOfNextYear = new Date(year + 1, 0, 1, 0, 0, 0, 0);
  const startOfMonth = new Date(year, month, 1, 0, 0, 0, 0);
  const startOfNextMonth = new Date(year, month + 1, 1, 0, 0, 0, 0);
  const parsedLocationId = locationId ? Number(locationId) : null;

  const assignments = await db.workAssignment.findMany({
    where: {
      ...getIdFieldFilter(idField, normalizedIds),
      ...(parsedLocationId ? { locationId: parsedLocationId } : {}),
      OR: [
        { statusId: null },
        {
          status: {
            statusCode: { notIn: EXCLUDED_HISTORY_ASSIGNMENT_STATUS_CODES }
          }
        }
      ],
      jobCard: {
        OR: [
          { currentStatusId: null },
          {
            currentStatus: {
              statusCode: { notIn: EXCLUDED_HISTORY_JOB_CARD_STATUS_CODES }
            }
          }
        ]
      }
    },
    select: {
      assignedUserId: true,
      mechanicId: true,
      jobCardId: true,
      assignedAt: true,
      completedAt: true,
      status: {
        select: {
          statusCode: true
        }
      }
    }
  });

  const setsByEntity = new Map();
  normalizedIds.forEach((id) => {
    setsByEntity.set(id, {
      month: new Set(),
      year: new Set(),
      completed: new Set()
    });
  });

  assignments.forEach((assignment) => {
    const key = idField === 'assignedUserId' ? assignment.assignedUserId : assignment.mechanicId;
    const entry = setsByEntity.get(key);
    if (!entry) return;

    const statusCode = String(assignment.status?.statusCode || '').trim().toUpperCase();
    if (assignment.completedAt || COMPLETED_ASSIGNMENT_STATUS_CODES.includes(statusCode)) {
      entry.completed.add(assignment.jobCardId);
    }

    if (!assignment.assignedAt) return;
    const assignedTime = new Date(assignment.assignedAt).getTime();
    if (assignedTime >= startOfYear.getTime() && assignedTime < startOfNextYear.getTime()) {
      entry.year.add(assignment.jobCardId);
      if (assignedTime >= startOfMonth.getTime() && assignedTime < startOfNextMonth.getTime()) {
        entry.month.add(assignment.jobCardId);
      }
    }
  });

  normalizedIds.forEach((id) => {
    const entry = setsByEntity.get(id);
    statsMap.set(id, {
      monthlyVehicleCount: entry.month.size,
      yearlyVehicleCount: entry.year.size,
      completedVehicleCount: entry.completed.size
    });
  });

  return statsMap;
};

const getMechanicAvailability = (activeJobCount, maxLimit = MAX_MECHANIC_ACTIVE_VEHICLES) => {
  const count = Number(activeJobCount || 0);
  const limit = Number(maxLimit || MAX_MECHANIC_ACTIVE_VEHICLES);
  const isAtCapacity = count >= limit;

  if (isAtCapacity) {
    return {
      activeJobCount: count,
      maxVehicleLimit: limit,
      isAtCapacity: true,
      availability: 'FULL',
      availabilityLabel: `Full (${count}/${limit})`
    };
  }

  if (count > 0) {
    return {
      activeJobCount: count,
      maxVehicleLimit: limit,
      isAtCapacity: false,
      availability: 'BUSY',
      availabilityLabel: `${count}/${limit} vehicles`
    };
  }

  return {
    activeJobCount: 0,
    maxVehicleLimit: limit,
    isAtCapacity: false,
    availability: 'AVAILABLE',
    availabilityLabel: `Available (0/${limit})`
  };
};

const computeCombinedMechanicStats = (mechanic, liveCounts = {}, activeJobCount = 0, targetYear = new Date().getFullYear()) => {
  const maxLimit = Number(mechanic?.maxVehicleLimit || MAX_MECHANIC_ACTIVE_VEHICLES);
  const statsYearMatches = Number(mechanic?.statsYear) === Number(targetYear);
  const openingMonthly = statsYearMatches ? Number(mechanic?.openingMonthlyCount || 0) : 0;
  const openingYearly = statsYearMatches ? Number(mechanic?.openingYearlyCount || 0) : 0;
  const openingCompleted = Number(mechanic?.totalCompletedCount || 0);

  return {
    ...getMechanicAvailability(activeJobCount, maxLimit),
    statsYear: Number(mechanic?.statsYear || targetYear),
    openingMonthlyCount: Number(mechanic?.openingMonthlyCount || 0),
    openingYearlyCount: Number(mechanic?.openingYearlyCount || 0),
    liveMonthlyCount: Number(liveCounts.monthlyVehicleCount || 0),
    liveYearlyCount: Number(liveCounts.yearlyVehicleCount || 0),
    liveCompletedCount: Number(liveCounts.completedVehicleCount || 0),
    monthlyVehicleCount: openingMonthly + Number(liveCounts.monthlyVehicleCount || 0),
    yearlyVehicleCount: openingYearly + Number(liveCounts.yearlyVehicleCount || 0),
    totalCompletedCount: openingCompleted + Number(liveCounts.completedVehicleCount || 0)
  };
};

const assertMechanicHasCapacity = async (tx, {
  mechanicId,
  locationId = null,
  excludeJobCardId = null,
  mechanicName = null,
  maxLimit = MAX_MECHANIC_ACTIVE_VEHICLES,
  idField = 'mechanicId'
}) => {
  const parsedMechanicId = Number(mechanicId);
  if (!parsedMechanicId) {
    return 0;
  }

  const effectiveLimit = Number(maxLimit || MAX_MECHANIC_ACTIVE_VEHICLES);
  const countMap = await getMechanicActiveJobCounts(tx, [parsedMechanicId], {
    locationId,
    excludeJobCardId,
    idField
  });
  const activeJobCount = countMap.get(parsedMechanicId) || 0;

  if (activeJobCount >= effectiveLimit) {
    const label = mechanicName || 'Selected mechanic';
    const error = new Error(
      `${label} has reached the maximum limit of ${effectiveLimit} active vehicles (${activeJobCount}/${effectiveLimit}). Complete an assigned vehicle before assigning another.`
    );
    error.statusCode = 400;
    throw error;
  }

  return activeJobCount;
};

module.exports = {
  MAX_MECHANIC_ACTIVE_VEHICLES,
  INACTIVE_ASSIGNMENT_STATUS_CODES,
  COMPLETED_ASSIGNMENT_STATUS_CODES,
  FINAL_JOB_CARD_STATUS_CODES,
  getMechanicActiveJobCounts,
  getMechanicPeriodVehicleCounts,
  getMechanicAvailability,
  computeCombinedMechanicStats,
  assertMechanicHasCapacity
};
