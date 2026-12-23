const prisma = require('../../config/db');
const { getSocket } = require('../../config/socket');
const { runFcmSenderWorkflow } = require('../../jobs/fcm-sender.job');

const ADVISOR_ROLE_SLUGS = ['crm-team', 'crm_team', 'advisor', 'service-advisor', 'service_advisor'];
const UNASSIGNED_ALERT_ROLE_SLUGS = ['manager', 'managing-director', 'managing_director', 'admin', 'floor-supervisor', 'floor_supervisor'];
const JOB_CARD_NOTIFY_ROLE_SLUGS = ['floor-supervisor', 'floor_supervisor'];

/**
 * Get start of current day (00:00:00.000)
 */
const getStartOfToday = () => {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now;
};

/**
 * Assign next advisor for the given location using persistent round-robin.
 * Only advisors who have logged in today (lastLoginAt >= startOfToday) are eligible.
 *
 * @param {Object} params
 * @param {number} params.locationId
 * @param {Object} [params.tx] Optional prisma transaction client
 * @returns {Promise<Object|null>} The assigned advisor user or null if none available.
 */
const getAdvisorWorkloadCounts = async ({ client = prisma, locationId, advisorIds, startOfToday = getStartOfToday() }) => {
  if (!Array.isArray(advisorIds) || advisorIds.length === 0) {
    return new Map();
  }

  const baseWhere = {
    ...(locationId ? { locationId: Number(locationId) } : {}),
    assignedAdvisorId: { in: advisorIds }
  };

  const [pendingGroups, jobCardGroups] = await Promise.all([
    client.gateEntry.groupBy({
      by: ['assignedAdvisorId'],
      where: {
        ...baseWhere,
        entryTime: { gte: startOfToday },
        exitTime: null,
        jobCards: { none: {} }
      },
      _count: { id: true }
    }),
    client.gateEntry.groupBy({
      by: ['assignedAdvisorId'],
      where: {
        ...baseWhere,
        OR: [
          {
            entryTime: { gte: startOfToday },
            jobCards: { some: {} }
          },
          {
            jobCards: {
              some: {
                createdAt: { gte: startOfToday }
              }
            }
          }
        ]
      },
      _count: { id: true }
    })
  ]);

  const pendingMap = new Map(pendingGroups.map((g) => [g.assignedAdvisorId, g._count.id]));
  const jobCardMap = new Map(jobCardGroups.map((g) => [g.assignedAdvisorId, g._count.id]));
  const countsMap = new Map();

  for (const advisorId of advisorIds) {
    const pendingCount = pendingMap.get(advisorId) || 0;
    const jobCardCount = jobCardMap.get(advisorId) || 0;
    countsMap.set(advisorId, {
      pendingCount,
      jobCardCount,
      totalCount: pendingCount + jobCardCount
    });
  }

  return countsMap;
};

const assignNextAdvisor = async ({ locationId, tx }) => {
  const client = tx || prisma;
  const numLocationId = Number(locationId);
  const startOfToday = getStartOfToday();

  const eligibleAdvisors = await client.user.findMany({
    where: {
      locationId: numLocationId,
      isActive: true,
      role: {
        slug: {
          in: ADVISOR_ROLE_SLUGS
        }
      },
      lastLoginAt: {
        gte: startOfToday
      }
    },
    orderBy: {
      id: 'asc'
    },
    select: {
      id: true,
      fullName: true,
      emailId: true,
      mobileNo: true,
      lastLoginAt: true
    }
  });

  if (!eligibleAdvisors || eligibleAdvisors.length === 0) {
    return null;
  }

  const workloadMap = await getAdvisorWorkloadCounts({
    client,
    locationId: numLocationId,
    advisorIds: eligibleAdvisors.map((advisor) => advisor.id),
    startOfToday
  });

  const advisorsWithWorkload = eligibleAdvisors.map((advisor) => {
    const counts = workloadMap.get(advisor.id) || { pendingCount: 0, jobCardCount: 0, totalCount: 0 };
    return {
      advisor,
      ...counts
    };
  });

  const minTotalCount = Math.min(...advisorsWithWorkload.map((a) => a.totalCount));
  const candidateAdvisors = advisorsWithWorkload
    .filter((a) => a.totalCount === minTotalCount)
    .map((a) => a.advisor);

  if (candidateAdvisors.length === 1) {
    const singleAdvisor = candidateAdvisors[0];
    await client.advisorAssignmentSequence.upsert({
      where: { locationId: numLocationId },
      create: { locationId: numLocationId, lastAdvisorId: singleAdvisor.id },
      update: { lastAdvisorId: singleAdvisor.id }
    });
    return singleAdvisor;
  }

  const sequence = await client.advisorAssignmentSequence.findUnique({
    where: { locationId: numLocationId }
  });

  let nextAdvisor;
  if (!sequence) {
    nextAdvisor = candidateAdvisors[0];
  } else {
    const lastIndex = candidateAdvisors.findIndex((a) => a.id === sequence.lastAdvisorId);
    if (lastIndex === -1) {
      nextAdvisor = candidateAdvisors[0];
    } else {
      const nextIndex = (lastIndex + 1) % candidateAdvisors.length;
      nextAdvisor = candidateAdvisors[nextIndex];
    }
  }

  await client.advisorAssignmentSequence.upsert({
    where: { locationId: numLocationId },
    create: { locationId: numLocationId, lastAdvisorId: nextAdvisor.id },
    update: { lastAdvisorId: nextAdvisor.id }
  });

  return nextAdvisor;
};

/**
 * Send real-time notifications for gate entry assignment.
 *
 * @param {Object} params
 * @param {Object|null} params.advisor
 * @param {Object} params.gateEntry
 * @param {string} params.registrationNumber
 * @param {number} params.locationId
 */
const notifyAssignment = async ({ advisor, gateEntry, registrationNumber, locationId }) => {
  const numLocationId = Number(locationId);

  try {
    const io = getSocket();

    if (advisor) {
      const notification = await prisma.notification.create({
        data: {
          userId: advisor.id,
          locationId: numLocationId,
          gateEntryId: gateEntry.id,
          title: 'Vehicle Assigned to You',
          message: `Vehicle ${registrationNumber} (Entry #${gateEntry.gateEntryNo}) has been assigned to you.`,
          type: 'ADVISOR_ASSIGNED',
          sentAt: null,
          retryCount: 0
        }
      });

      if (io) {
        const notifPayload = {
          id: notification.id,
          title: notification.title,
          message: notification.message,
          gateEntryId: gateEntry.id,
          gateEntryNo: gateEntry.gateEntryNo,
          registrationNumber,
          createdAt: notification.createdAt
        };
        io.to(`user:${advisor.id}`).emit('new-notification', notifPayload);
        io.to(`user:${advisor.id}`).emit('notification-created', notifPayload);
        io.to(`location:${numLocationId}`).emit('gate-entry-assigned', {
          gateEntryId: gateEntry.id,
          gateEntryNo: gateEntry.gateEntryNo,
          assignedAdvisor: {
            id: advisor.id,
            fullName: advisor.fullName
          }
        });
      }
    } else {
      const managers = await prisma.user.findMany({
        where: {
          locationId: numLocationId,
          isActive: true,
          role: {
            slug: {
              in: UNASSIGNED_ALERT_ROLE_SLUGS
            }
          }
        },
        select: { id: true }
      });

      for (const manager of managers) {
        const notification = await prisma.notification.create({
          data: {
            userId: manager.id,
            locationId: numLocationId,
            gateEntryId: gateEntry.id,
            title: 'Unassigned Gate Entry - No Advisor Logged In',
            message: `Vehicle ${registrationNumber} entered the gate, but no Advisor has logged in today at this location.`,
            type: 'ADVISOR_UNASSIGNED_ALERT',
            sentAt: null,
            retryCount: 0
          }
        });

        if (io) {
          const notifPayload = {
            id: notification.id,
            title: notification.title,
            message: notification.message,
            gateEntryId: gateEntry.id,
            gateEntryNo: gateEntry.gateEntryNo,
            registrationNumber,
            createdAt: notification.createdAt
          };
          io.to(`user:${manager.id}`).emit('new-notification', notifPayload);
          io.to(`user:${manager.id}`).emit('notification-created', notifPayload);
        }
      }
    }

    runFcmSenderWorkflow().catch((fcmErr) => {
      console.warn('Immediate FCM dispatch warning:', fcmErr?.message);
    });
  } catch (error) {
    console.warn('Failed to send assignment notification:', error?.message);
  }
};

/**
 * When a Job Card is created, update the gate entry's assigned advisor
 * to the actual creator if different (keeps reports accurate).
 */
const updateAssignedAdvisorOnJobCard = async ({ gateEntryId, createdByUserId, tx }) => {
  if (!gateEntryId || !createdByUserId) return;

  const client = tx || prisma;
  try {
    const entry = await client.gateEntry.findUnique({
      where: { id: Number(gateEntryId) },
      select: { id: true, assignedAdvisorId: true }
    });

    if (entry && entry.assignedAdvisorId !== Number(createdByUserId)) {
      await client.gateEntry.update({
        where: { id: Number(gateEntryId) },
        data: { assignedAdvisorId: Number(createdByUserId) }
      });
    }
  } catch (error) {
    console.warn('Failed to sync assigned advisor on job card creation:', error?.message);
  }
};

const notifyGateEntryCreated = notifyAssignment;

/**
 * After a job card is created, notify floor supervisors at that location
 * and send the push immediately using user_device_tokens.token.
 */
const notifyJobCardCreated = async ({ jobCard, gateEntry, registrationNumber, locationId, createdByUserId }) => {
  const numLocationId = Number(locationId);

  try {
    const recipients = await prisma.user.findMany({
      where: {
        locationId: numLocationId,
        isActive: true,
        ...(createdByUserId ? { id: { not: Number(createdByUserId) } } : {}),
        role: {
          slug: {
            in: JOB_CARD_NOTIFY_ROLE_SLUGS
          }
        }
      },
      select: { id: true, fullName: true }
    });

    if (recipients.length === 0) {
      return;
    }

    const io = getSocket();
    const title = 'Job Card Created';
    const message = `Job card ${jobCard.jobCardNo} created for vehicle ${registrationNumber} (Entry #${gateEntry.gateEntryNo}).`;

    for (const recipient of recipients) {
      const notification = await prisma.notification.create({
        data: {
          userId: recipient.id,
          locationId: numLocationId,
          gateEntryId: gateEntry.id,
          jobCardId: jobCard.id,
          title,
          message,
          type: 'JOB_CARD_CREATED',
          sentAt: null,
          retryCount: 0
        }
      });

      if (io) {
        const notifPayload = {
          id: notification.id,
          title: notification.title,
          message: notification.message,
          gateEntryId: gateEntry.id,
          gateEntryNo: gateEntry.gateEntryNo,
          jobCardId: jobCard.id,
          jobCardNo: jobCard.jobCardNo,
          registrationNumber,
          createdAt: notification.createdAt
        };
        io.to(`user:${recipient.id}`).emit('new-notification', notifPayload);
        io.to(`user:${recipient.id}`).emit('notification-created', notifPayload);
      }
    }

    const deviceTokens = await prisma.userDeviceToken.findMany({
      where: {
        userId: { in: recipients.map((recipient) => recipient.id) },
        isActive: true,
        platform: { in: ['android', 'ios', 'ANDROID', 'IOS'] }
      },
      select: {
        userId: true,
        token: true
      }
    });

    if (deviceTokens.length === 0) {
      console.warn(`[Job Card Notify] No active FCM token in user_device_tokens for job card ${jobCard.jobCardNo}.`);
    }

    runFcmSenderWorkflow().catch((fcmErr) => {
      console.warn('Immediate FCM dispatch warning:', fcmErr?.message);
    });
  } catch (error) {
    console.warn('Failed to send job card notification:', error?.message);
  }
};

const notifyAdditionalWorkRequested = async ({ jobCard, approval, services = [], locationId, requestedByUserId }) => {
  const numLocationId = Number(locationId || jobCard?.locationId);
  if (!jobCard?.id || !approval?.id || !numLocationId) return;

  try {
    let recipients = [];
    const primaryAdvisorId = jobCard.gateEntry?.assignedAdvisorId ? Number(jobCard.gateEntry.assignedAdvisorId) : null;
    const creatorId = jobCard.createdById ? Number(jobCard.createdById) : null;

    if (primaryAdvisorId) {
      const advisor = await prisma.user.findFirst({
        where: { id: primaryAdvisorId, isActive: true },
        select: { id: true, fullName: true }
      });
      if (advisor) recipients.push(advisor);
    }

    if (recipients.length === 0 && creatorId) {
      const creator = await prisma.user.findFirst({
        where: { id: creatorId, isActive: true },
        select: { id: true, fullName: true }
      });
      if (creator) recipients.push(creator);
    }

    if (recipients.length === 0) {
      recipients = await prisma.user.findMany({
        where: {
          locationId: numLocationId,
          isActive: true,
          role: {
            slug: { in: ADVISOR_ROLE_SLUGS }
          }
        },
        select: { id: true, fullName: true }
      });
    }

    if (requestedByUserId && recipients.length > 1) {
      recipients = recipients.filter((r) => r.id !== Number(requestedByUserId));
    }

    if (recipients.length === 0) return;

    const io = getSocket();
    const vehicleNo = jobCard.vehicle?.registrationNo || 'vehicle';
    const amount = Number(approval.totalAmount || 0).toLocaleString('en-IN');
    const codeLabel = approval.approvalCode ? ` (${approval.approvalCode})` : '';
    const title = 'Additional Work Pending Follow-up';
    const message = `Additional work${codeLabel} requested for ${vehicleNo} (${jobCard.jobCardNo}) — Rs. ${amount}. Follow up with customer to approve or reject.`;

    for (const recipient of recipients) {
      const notification = await prisma.notification.create({
        data: {
          userId: recipient.id,
          locationId: numLocationId,
          gateEntryId: jobCard.gateEntry?.id || jobCard.gateEntryId || null,
          jobCardId: jobCard.id,
          title,
          message,
          type: 'ADDITIONAL_WORK_PENDING',
          sentAt: null,
          retryCount: 0
        }
      });

      if (io) {
        const notifPayload = {
          id: notification.id,
          type: notification.type,
          title: notification.title,
          message: notification.message,
          gateEntryId: jobCard.gateEntry?.id || jobCard.gateEntryId || null,
          jobCardId: jobCard.id,
          jobCardNo: jobCard.jobCardNo,
          approvalId: approval.id,
          approvalCode: approval.approvalCode,
          registrationNumber: vehicleNo,
          createdAt: notification.createdAt
        };
        io.to(`user:${recipient.id}`).emit('new-notification', notifPayload);
        io.to(`user:${recipient.id}`).emit('notification-created', notifPayload);
      }
    }

    runFcmSenderWorkflow().catch((fcmErr) => {
      console.warn('Immediate FCM dispatch warning:', fcmErr?.message);
    });
  } catch (error) {
    console.warn('Failed to send additional work advisor notification:', error?.message);
  }
};

module.exports = {
  ADVISOR_ROLE_SLUGS,
  UNASSIGNED_ALERT_ROLE_SLUGS,
  getStartOfToday,
  getAdvisorWorkloadCounts,
  assignNextAdvisor,
  notifyAssignment,
  notifyGateEntryCreated,
  notifyJobCardCreated,
  notifyAdditionalWorkRequested,
  updateAssignedAdvisorOnJobCard
};
