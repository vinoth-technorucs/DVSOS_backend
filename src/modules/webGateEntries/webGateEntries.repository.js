const prisma = require('../../config/db');
const {
  ADVISOR_ROLE_SLUGS,
  getAdvisorWorkloadCounts
} = require('../advisorAssignment/advisorAssignment.service');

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

  const workloadMap = await getAdvisorWorkloadCounts({
    client: prisma,
    locationId,
    advisorIds: advisors.map((a) => a.id)
  });

  return advisors.map((advisor) => {
    const counts = workloadMap.get(advisor.id) || { pendingCount: 0, jobCardCount: 0, totalCount: 0 };
    return {
      ...advisor,
      ...counts
    };
  });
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
