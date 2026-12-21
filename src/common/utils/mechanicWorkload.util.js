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

const normalizeUserIds = (userIds = []) => {
  return Array.from(new Set(userIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)));
};

const getMechanicActiveJobCounts = async (db, userIds = [], { locationId = null, excludeJobCardId = null } = {}) => {
  const normalizedUserIds = normalizeUserIds(userIds);
  const countMap = new Map();

  if (normalizedUserIds.length === 0) {
    return countMap;
  }

  const parsedLocationId = locationId ? Number(locationId) : null;
  const parsedExcludeJobCardId = excludeJobCardId ? Number(excludeJobCardId) : null;

  const assignments = await db.workAssignment.findMany({
    where: {
      assignedUserId: { in: normalizedUserIds },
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
      jobCardId: true
    }
  });

  const jobCardSets = new Map();
  assignments.forEach((assignment) => {
    if (!jobCardSets.has(assignment.assignedUserId)) {
      jobCardSets.set(assignment.assignedUserId, new Set());
    }
    jobCardSets.get(assignment.assignedUserId).add(assignment.jobCardId);
  });

  normalizedUserIds.forEach((id) => {
    countMap.set(id, jobCardSets.get(id)?.size || 0);
  });

  return countMap;
};

const getMechanicPeriodVehicleCounts = async (db, userIds = [], { locationId = null, referenceDate = new Date() } = {}) => {
  const normalizedUserIds = normalizeUserIds(userIds);
  const statsMap = new Map();

  if (normalizedUserIds.length === 0) {
    return statsMap;
  }

  const ref = new Date(referenceDate);
  const year = ref.getFullYear();
  const month = ref.getMonth();
  const startOfYear = new Date(year, 0, 1, 0, 0, 0, 0);
  const startOfNextYear = new Date(year + 1, 0, 1, 0, 0, 0, 0);
  const startOfMonth = new Date(year, month, 1, 0, 0, 0, 0);
  const startOfNextMonth = new Date(year, month + 1, 1, 0, 0, 0, 0);
  const parsedLocationId = locationId ? Number(locationId) : null;

  const assignments = await db.workAssignment.findMany({
    where: {
      assignedUserId: { in: normalizedUserIds },
      assignedAt: {
        gte: startOfYear,
        lt: startOfNextYear
      },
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
      jobCardId: true,
      assignedAt: true
    }
  });

  const setsByUser = new Map();
  normalizedUserIds.forEach((id) => {
    setsByUser.set(id, {
      month: new Set(),
      year: new Set()
    });
  });

  assignments.forEach((assignment) => {
    const entry = setsByUser.get(assignment.assignedUserId);
    if (!entry || !assignment.assignedAt) return;
    const assignedTime = new Date(assignment.assignedAt).getTime();
    entry.year.add(assignment.jobCardId);
    if (assignedTime >= startOfMonth.getTime() && assignedTime < startOfNextMonth.getTime()) {
      entry.month.add(assignment.jobCardId);
    }
  });

  normalizedUserIds.forEach((id) => {
    const entry = setsByUser.get(id);
    statsMap.set(id, {
      monthlyVehicleCount: entry.month.size,
      yearlyVehicleCount: entry.year.size
    });
  });

  return statsMap;
};

const getMechanicAvailability = (activeJobCount, maxLimit = MAX_MECHANIC_ACTIVE_VEHICLES) => {
  const count = Number(activeJobCount || 0);
  const isAtCapacity = count >= maxLimit;

  if (isAtCapacity) {
    return {
      activeJobCount: count,
      maxVehicleLimit: maxLimit,
      isAtCapacity: true,
      availability: 'FULL',
      availabilityLabel: `Full (${count}/${maxLimit})`
    };
  }

  if (count > 0) {
    return {
      activeJobCount: count,
      maxVehicleLimit: maxLimit,
      isAtCapacity: false,
      availability: 'BUSY',
      availabilityLabel: `${count}/${maxLimit} vehicles`
    };
  }

  return {
    activeJobCount: 0,
    maxVehicleLimit: maxLimit,
    isAtCapacity: false,
    availability: 'AVAILABLE',
    availabilityLabel: `Available (0/${maxLimit})`
  };
};

const assertMechanicHasCapacity = async (tx, {
  mechanicId,
  locationId = null,
  excludeJobCardId = null,
  mechanicName = null
}) => {
  const parsedMechanicId = Number(mechanicId);
  if (!parsedMechanicId) {
    return 0;
  }

  const countMap = await getMechanicActiveJobCounts(tx, [parsedMechanicId], {
    locationId,
    excludeJobCardId
  });
  const activeJobCount = countMap.get(parsedMechanicId) || 0;

  if (activeJobCount >= MAX_MECHANIC_ACTIVE_VEHICLES) {
    const label = mechanicName || 'Selected mechanic';
    const error = new Error(
      `${label} has reached the maximum limit of ${MAX_MECHANIC_ACTIVE_VEHICLES} active vehicles (${activeJobCount}/${MAX_MECHANIC_ACTIVE_VEHICLES}). Complete an assigned vehicle before assigning another.`
    );
    error.statusCode = 400;
    throw error;
  }

  return activeJobCount;
};

module.exports = {
  MAX_MECHANIC_ACTIVE_VEHICLES,
  INACTIVE_ASSIGNMENT_STATUS_CODES,
  FINAL_JOB_CARD_STATUS_CODES,
  getMechanicActiveJobCounts,
  getMechanicPeriodVehicleCounts,
  getMechanicAvailability,
  assertMechanicHasCapacity
};
