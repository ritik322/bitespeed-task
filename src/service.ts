import { PrismaClient, Contact } from '@prisma/client';
const prisma = new PrismaClient();

function formatResponse(primaryContact: Contact, secondaryContacts: Contact[]) {
  const allContacts = [primaryContact, ...secondaryContacts];

  const emailSet = new Set(allContacts.map((c) => c.email).filter(Boolean));
  const phoneSet = new Set(allContacts.map((c) => c.phoneNumber).filter(Boolean));

  if (primaryContact.email) emailSet.delete(primaryContact.email);
  if (primaryContact.phoneNumber) phoneSet.delete(primaryContact.phoneNumber);

  const emails = [primaryContact.email, ...Array.from(emailSet)].filter(Boolean);
  const phoneNumbers = [primaryContact.phoneNumber, ...Array.from(phoneSet)].filter(Boolean);
  const secondaryContactIds = allContacts.filter(c => c.id !== primaryContact.id).map(c => c.id);

  return {
    contact: {
      primaryContactId: primaryContact.id,
      emails,
      phoneNumbers,
      secondaryContactIds,
    },
  };
}

export async function identifyContact(email?: string, phoneNumber?: string) {
  const matchingContacts = await prisma.contact.findMany({
    where: {
      OR: [
        { email: email ?? undefined },
        { phoneNumber: phoneNumber?.toString() ?? undefined },
      ].filter(c => c.email || c.phoneNumber),
    },
    orderBy: { createdAt: 'asc' },
  });

  if (matchingContacts.length === 0) {
    const newContact = await prisma.contact.create({
      data: {
        email: email,
        phoneNumber: phoneNumber?.toString(),
        linkPrecedence: 'primary',
      },
    });
    return formatResponse(newContact, []);
  }

  let primaryContact = matchingContacts[0];
  const secondaryContacts = matchingContacts.slice(1);

  const primaryContactsToUpdate = matchingContacts.filter(
    (c) => c.linkPrecedence === 'primary' && c.id !== primaryContact.id
  );

  const newInfo = {
    email: email && !matchingContacts.some(c => c.email === email),
    phoneNumber: phoneNumber && !matchingContacts.some(c => c.phoneNumber === phoneNumber)
  }

  let shouldCreateNewContact = newInfo.email || newInfo.phoneNumber;

  if (primaryContactsToUpdate.length > 0 || shouldCreateNewContact) {
    const transactionPayload = [];
    
    if (shouldCreateNewContact) {
      transactionPayload.push(
        prisma.contact.create({
          data: {
            email: email,
            phoneNumber: phoneNumber?.toString(),
            linkedId: primaryContact.id,
            linkPrecedence: 'secondary',
          },
        })
      );
    }
    
    if (primaryContactsToUpdate.length > 0) {
      const idsToUpdate = primaryContactsToUpdate.map(c => c.id);
      transactionPayload.push(
        prisma.contact.updateMany({
          where: { id: { in: idsToUpdate } },
          data: {
            linkedId: primaryContact.id,
            linkPrecedence: 'secondary',
          },
        })
      );
    }
    
    await prisma.$transaction(transactionPayload);
  }

  const allLinkedContacts = await prisma.contact.findMany({
    where: {
      OR: [
        { id: primaryContact.id },
        { linkedId: primaryContact.id }
      ]
    },
  });

  const finalPrimary = allLinkedContacts.find(c => c.id === primaryContact.id)!;
  const finalSecondaries = allLinkedContacts.filter(c => c.id !== primaryContact.id);

  return formatResponse(finalPrimary, finalSecondaries);
}