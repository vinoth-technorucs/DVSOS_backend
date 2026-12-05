const prisma = require('../../config/db');
const { ADVISOR_ROLE_SLUGS } = require('../advisorAssignment/advisorAssignment.service');

const findActiveAdvisorsByLocation = async (locationId) => {
  const advisors = await prisma.user.findMany({
    where: {
      ...(locationId ? { locationId: Number(locationId) } : {}),
      isActive: true,
      role: {
        slug: {
          in: ADVISOR_ROLE_SLUGS
        }
      }
    },
    orderBy: { fullName: 'asc' },
    select: {
      id: true,
      fullName: true,
      emailId: true,
      employeeCode: true,
      locationId: true,
      lastLoginAt: true
    }
  });

  if (advisors.length === 0) {
    return [];
  }

  const pendingGroups = await prisma.gateEntry.groupBy({
    by: ['assignedAdvisorId'],
    where: {
      ...(locationId ? { locationId: Number(locationId) } : {}),
      assignedAdvisorId: { in: advisors.map((a) => a.id) },
      exitTime: null,
      jobCards: { none: {} }
    },
    _count: { id: true }
  });

  const pendingMap = new Map(
    pendingGroups.map((g) => [g.assignedAdvisorId, g._count.id])
  );

  return advisors.map((advisor) => ({
    ...advisor,
    pendingCount: pendingMap.get(advisor.id) || 0
  }));
};

const findGateEntryForAssignment = async (gateEntryId, tx = prisma) => {
  return tx.gateEntry.findUnique({
    where: { id: Number(gateEntryId) },
    include: {
      vehicle: {
        select: {
          id: true,
          registrationNo: true
        }
      },
      status: {
        select: {
          statusCode: true
        }
      },
      assignedAdvisor: {
        select: {
          id: true,
          fullName: true
        }
      },
      jobCards: {
        select: {
          id: true,
          jobCardNo: true
        }
      }
    }
  });
};

const findActiveAdvisorById = async (advisorId, tx = prisma) => {
  return tx.user.findFirst({
    where: {
      id: Number(advisorId),
      isActive: true,
      role: {
        slug: {
          in: ADVISOR_ROLE_SLUGS
        }
      }
    },
    select: {
      id: true,
      fullName: true,
      emailId: true,
      mobileNo: true,
      locationId: true
    }
  });
};

const updateGateEntryAssignedAdvisor = async (tx, gateEntryId, advisorId, modifiedById) => {
  return tx.gateEntry.update({
    where: { id: Number(gateEntryId) },
    data: {
      assignedAdvisorId: Number(advisorId),
      modifiedById: modifiedById ? Number(modifiedById) : null
    },
    select: {
      id: true,
      gateEntryNo: true,
      locationId: true,
      assignedAdvisorId: true
    }
  });
};

module.exports = {
  findActiveAdvisorsByLocation,
  findGateEntryForAssignment,
  findActiveAdvisorById,
  updateGateEntryAssignedAdvisor
};
